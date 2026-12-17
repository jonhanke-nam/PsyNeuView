/**
 * Settings: a sidebar of sections, one shown at a time. (#119, #1290)
 *
 * Reachable via the gear icon in the toolbar, the Mac app's ⌘, and `openSettings(section)` (settings/sections.ts). It reopens on
 * the section shown last; About the first time.
 *
 * This is the one Settings (#1279, PsyNeuView-MacApp#200): inside the Mac app
 * the settings only the app can act on appear in the sections they belong to,
 * read and written through its pnvSettings bridge. Every setting has one
 * control; docs/settings-inventory.yaml lists them with their section, and
 * docs/settings-etiquette.md says how a new one is placed.
 *
 * Version and install data is fetched from `/api/settings/info` on open (#120);
 * install controls are gated by `/api/settings/install/capabilities` (#130).
 *
 * A search field tops the sidebar (#271): typing lists the matching settings
 * in place of the sections, and choosing one opens its section and flashes
 * its control. ⌘F (Ctrl+F) focuses it.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { record } from "@/utils/activityLog";
import { noteUiFact, rememberServerInfo } from "@/utils/diagnostics";
import { hasSettingsBridge } from "@/utils/macAppSettings";
import type { PsyNeuLinkInfo } from "@/utils/pnlSources";
import { DialogHeader } from "./dialog/DialogHeader";
import { useDismiss } from "./dialog/useDismiss";
import { AboutSection } from "./settings/AboutSection";
import { AppearanceSection } from "./settings/AppearanceSection";
import { AssistantSection } from "./settings/AssistantSection";
import { useAssistantStore } from "@/stores/assistantStore";
import { DeveloperSection } from "./settings/DeveloperSection";
import { FoldersSection } from "./settings/FoldersSection";
import { GeneralSection } from "./settings/GeneralSection";
import { OpenMenuSection } from "./settings/OpenMenuSection";
import { ReportsSection } from "./settings/ReportsSection";
import { ShortcutsSection } from "./settings/ShortcutsSection";
import { TutorialsVoiceSection } from "./settings/TutorialsVoiceSection";
import {
  SettingsSearchField,
  SettingsSearchResults,
  revealSettingControl,
  useFindFocuses,
} from "./settings/SettingsSearch";
import type { SettingsSearchEntry } from "./settings/settingsSearchIndex";
import {
  availableSectionOrDefault,
  availableSections,
  loadLastSection,
  persistLastSection,
  type SettingsSectionId,
} from "./settings/sections";
import type { InstallCapabilities, SettingsInfo } from "./settings/types";
import { Button } from "./Button";
import { DIALOG_SCRIM_BOTTOM } from "@/constants/zLayers";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** The section asked for by whoever opened Settings; null means the last one shown. */
  section?: SettingsSectionId | null;
}

export function SettingsPanel({ isOpen, onClose, section: requested = null }: Props) {
  const [info, setInfo] = useState<SettingsInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [capabilities, setCapabilities] = useState<InstallCapabilities | null>(null);
  // Snapshot of the PsyNeuLink install that was current just before an install
  // started. Set when InstallControls succeeds so the user can see "you went
  // from X to Y" without having to remember what was installed before. Cleared
  // on close/reopen so the panel doesn't claim a previous version that's stale.
  const [previousPnl, setPreviousPnl] = useState<PsyNeuLinkInfo | null>(null);
  const inMacApp = hasSettingsBridge();
  // AI assistant (#179): listed only where the backend has the capability.
  const assistantAvailable = useAssistantStore((s) => s.available === true);
  const loadAssistant = useAssistantStore((s) => s.load);
  const [section, setSection] = useState<SettingsSectionId>(() => availableSectionOrDefault(loadLastSection(), inMacApp, assistantAvailable));

  // Refetch /settings/info. Called once on open and again after a successful
  // install so the panel reflects the new install without a page reload —
  // dist metadata is read fresh from disk so the new install shows up
  // immediately even though the backend process hasn't restarted.
  const refreshInfo = useCallback(async () => {
    try {
      const resp = await fetch("/api/settings/info");
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data: SettingsInfo = await resp.json();
      rememberServerInfo(data);
      setInfo(data);
    } catch (e) {
      setLoadError(String(e));
    }
  }, []);

  const handleInstallSucceeded = useCallback(
    (snapshot: PsyNeuLinkInfo) => {
      setPreviousPnl(snapshot);
      refreshInfo();
    },
    [refreshInfo],
  );

  // The model runner finds out what PsyNeuLink can do as it starts (#816):
  // ask again until it has.
  useEffect(() => {
    if (!isOpen || info?.health?.status !== "unknown") return;
    const timer = setTimeout(refreshInfo, 2000);
    return () => clearTimeout(timer);
  }, [isOpen, info, refreshInfo]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setInfo(null);
    setLoadError(null);
    setCapabilities(null);
    setPreviousPnl(null);
    setSection(availableSectionOrDefault(requested ?? loadLastSection(), inMacApp, useAssistantStore.getState().available === true));
    void loadAssistant();

    fetch("/api/settings/info")
      .then(async (resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.json();
      })
      .then((data: SettingsInfo) => {
        rememberServerInfo(data);
        if (!cancelled) setInfo(data);
      })
      .catch((e) => {
        if (!cancelled) setLoadError(String(e));
      });

    fetch("/api/settings/install/capabilities")
      .then((resp) => (resp.ok ? resp.json() : null))
      .then((data: InstallCapabilities | null) => {
        if (!cancelled && data) setCapabilities(data);
      })
      .catch(() => {
        // Capabilities probe is non-fatal — without it we just don't show controls.
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, requested, inMacApp, loadAssistant]);

  const showSection = (id: SettingsSectionId) => {
    setSection(id);
    persistLastSection(id);
  };

  // Settings search (#271).
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<{ control: string; at: number; fallback?: SettingsSearchEntry["fallback"] } | null>(null);
  const chooseResult = (e: SettingsSearchEntry) => {
    showSection(e.section);
    record("menu", `Settings search › ${e.id}`, { query, setting: e.id });
    // `at` so choosing the same one again flashes it again.
    setTarget({ control: e.control, at: Date.now(), fallback: e.fallback });
  };
  useEffect(() => {
    if (!target) return;
    const fallback = target.fallback;
    // A simple view that isn't shown here goes to its full form instead.
    const onMissing = fallback
      ? () => {
          showSection(fallback.section);
          setTarget({ control: fallback.control, at: Date.now() });
        }
      : undefined;
    return revealSettingControl(contentRef.current, target.control, onMissing);
    // showSection is remade each render; target and section say when to look.
  }, [target, section]);
  useEffect(() => {
    if (isOpen) return;
    setQuery("");
    setTarget(null);
  }, [isOpen]);
  useFindFocuses(searchRef, isOpen);

  // The diagnostics snapshot (#1287) says whether Settings is open and on
  // which section; the activity log gets the section each time it changes.
  useEffect(() => {
    noteUiFact({ settingsOpen: isOpen, activeSettingsSection: isOpen ? section : null });
    if (isOpen) record("menu", `Settings › ${section}`, { section });
  }, [isOpen, section]);

  // Escape closes Settings (#1288) — except while a shortcut is being recorded:
  // the recorder handles Escape itself, before this sees it (see useDismiss).
  useDismiss(isOpen, onClose);

  if (!isOpen) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0, bottom: DIALOG_SCRIM_BOTTOM,
        background: "var(--pnv-scrim)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 10000,
      }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-dialog-title"
        data-testid="settings-panel"
        data-pnv-where="Settings"
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--pnv-surface)",
          borderRadius: 12,
          maxWidth: 880,
          width: "92%",
          height: "min(85vh, 720px)",
          // Within the backdrop, which stops above a walkthrough's bar.
          maxHeight: `calc(100vh - ${DIALOG_SCRIM_BOTTOM} - 24px)`,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          boxShadow: "var(--pnv-shadow-dialog)",
        }}
      >
        <DialogHeader title="Settings" titleId="settings-dialog-title" onClose={onClose} />

        <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
          <nav
            aria-label="Settings sections"
            data-testid="settings-sidebar"
            style={{
              width: "calc(180px * var(--pnv-text-scale))", // #111: grows with the text
              flexShrink: 0,
              padding: "12px 8px",
              borderRight: "1px solid var(--pnv-border-faint)",
              background: "var(--pnv-surface-muted)",
              display: "flex",
              flexDirection: "column",
              gap: 2,
            }}
          >
            <SettingsSearchField
              ref={searchRef}
              query={query}
              onQueryChange={setQuery}
              inMacApp={inMacApp}
              assistant={assistantAvailable}
              onChoose={chooseResult}
            />
            {query.trim() ? (
              <SettingsSearchResults query={query} inMacApp={inMacApp} assistant={assistantAvailable} onChoose={chooseResult} />
            ) : availableSections(inMacApp, assistantAvailable).map((s) => {
              const active = s.id === section;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => showSection(s.id)}
                  aria-current={active ? "page" : undefined}
                  data-testid={`settings-section-${s.id}`}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    textAlign: "left",
                    padding: "6px 10px",
                    fontSize: "var(--pnv-fs-13)",
                    fontWeight: active ? 600 : 400,
                    color: active ? "var(--pnv-primary)" : "var(--pnv-text-body)",
                    background: active ? "var(--pnv-primary-tint)" : "transparent",
                    border: "none",
                    borderRadius: 6,
                    cursor: "pointer",
                  }}
                >
                  {s.label}
                </button>
              );
            })}
          </nav>

          <div
            ref={contentRef}
            data-testid={`settings-content-${section}`}
            style={{ flex: 1, minWidth: 0, overflowY: "auto", padding: "16px 24px" }}
          >
            {section === "about" && <AboutSection info={info} loadError={loadError} />}
            {section === "general" && (
              <GeneralSection
                info={info}
                loadError={loadError}
                capabilities={capabilities}
                onInstallSucceeded={handleInstallSucceeded}
              />
            )}
            {section === "appearance" && <AppearanceSection />}
            {section === "tutorials-voice" && <TutorialsVoiceSection />}
            {section === "open-menu" && <OpenMenuSection />}
            {section === "folders" && <FoldersSection />}
            {section === "assistant" && <AssistantSection />}
            {section === "reports" && <ReportsSection />}
            {section === "shortcuts" && (
              <ShortcutsSection
                deployment={
                  // Inside the Mac app the WKWebView gets chords the browser
                  // would otherwise keep, so what is bindable differs by mode.
                  info?.deployment?.mode === "mac_app" ? "macApp" : "browser"
                }
              />
            )}
            {section === "developer" && (
              <DeveloperSection
                info={info}
                loadError={loadError}
                capabilities={capabilities}
                previousPnl={previousPnl}
                onInstallSucceeded={handleInstallSucceeded}
              />
            )}
          </div>
        </div>

        {/* The footer stays put too; the × in the header is the one labelled
            plainly "Close", so this one says what it closes. Closing is the
            only way out of Settings, so Close is the primary and the default
            button: Return closes it (docs/ui-style-conventions.md, #1302). */}
        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            padding: "10px 20px",
            borderTop: "1px solid var(--pnv-border-faint)",
            flexShrink: 0,
          }}
        >
          <Button kind="primary" size="compact" isDefault onClick={onClose} aria-label="Close Settings" data-testid="settings-close">
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
