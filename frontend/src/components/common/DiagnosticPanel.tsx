/**
 * The status bar under the toolbar (#605): what the model on screen is, and
 * whether its file is being watched. One line, always the same height.
 *
 * Left: the composition being viewed, its counts (with correct singulars),
 * and a yellow "⚠ 1" when the model has warnings, or a red "Didn't build"
 * when it doesn't build. Right: "● Watching <file>". The arrow and the
 * summary are one toggle (#638): ▸ to unfold, ▾ to fold, in the same place,
 * and focus stays on it. Unfolded: the whole file's totals, the warnings
 * with Go to line, Convert / Revert, and a grey footer with the load time,
 * the PsyNeuLink version and the import style. The app update notice has a
 * row of its own under this bar (UpdateNoticeRow).
 */

import { DisclosureArrow } from "@/components/common/Disclosure";
import { useState, useEffect, type CSSProperties } from "react";
import { useModelStore } from "@/stores/modelStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { useLoadTimingStore } from "@/stores/loadTimingStore";
import { useStatusBarWarningsStore } from "@/stores/statusBarWarningsStore";
import { useUIStore } from "@/stores/uiStore";
import { DialogHeader } from "./dialog/DialogHeader";
import { useModelAccess } from "@/hooks/useModelAccess";
import { useDismiss } from "./dialog/useDismiss";
import { Button } from "./Button";
import { hasUnsavedCode, ReplaceCodeDialog } from "./ReplaceCodeDialog";
import { SyncIndicator } from "./SyncIndicator";
import { OutOfDateSummary } from "./OutOfDateSummary";
import { useMenuBarStore } from "@/stores/menuBarStore";
import { DIALOG_SCRIM_BOTTOM } from "@/constants/zLayers";
import { editModel, replaceCode } from "@/utils/modelEdit";
import { abbreviateHome } from "@/utils/modelTitle";
import { requestSaveCopy } from "@/utils/saveRequest";
import { isStandardFormat } from "@/utils/modelFormat";
import { modelViewOptions } from "@/utils/showGraphLoadRequest";
import {
  countsFor,
  fileCountsText,
  loadedInText,
  viewedCountsText,
  warningBadgeLabel,
  warningBadgeText,
  warningBadgeTip,
  warningLine,
} from "@/utils/statusBar";

// Provenance of a vendored model file (#835): which upstream repo/file/commit
// it was vendored from, plus a GitHub permalink. null for user files / raw
// scripts. Shape mirrors backend app/services/lineage.py parse_lineage().
export interface LineageInfo {
  repo: string;
  sourcePath: string | null;
  commit: string | null;
  commitTag: string | null;
  vendoredDate: string | null;
  refs: string[];
  url: string | null;
}

interface Diagnostics {
  mechanismCount: number;
  projectionCount: number;
  compositionCount: number;
  compositionCounts?: Record<string, { mechanismCount: number; projectionCount: number; nestedCompositionCount: number }>;
  editableVars: string[];
  readOnlyVars: string[];
  generatedVars?: string[];
  importStyle: string;
  isStandardized: boolean;
  pnlVersion: string;
  lineage?: LineageInfo | null;
  warnings: string[];
  notices?: string[];
}

/** The bar's one height (B14): a badge or a notice no longer makes it taller. */
export const STATUS_BAR_HEIGHT = 22;

/**
 * The diagnostics bar's ground and edge (#109): amber when there is something
 * to act on, the toolbar's neutral grey when there is not.
 */
export function diagnosticsBarColours(hasIssues: boolean): { background: string; borderBottom: string } {
  return hasIssues
    ? { background: "var(--pnv-warning-tint)", borderBottom: "1px solid var(--pnv-warning-border)" }
    : { background: "var(--pnv-surface-muted)", borderBottom: "1px solid var(--pnv-border-faint)" };
}

/** The badge's box, yellow for warnings and red for a model that didn't build. */
function badgeStyle(tone: "warning" | "danger"): CSSProperties {
  return {
    display: "inline-flex",
    alignItems: "center",
    flexShrink: 0,
    boxSizing: "border-box",
    height: 16,
    padding: "0 5px",
    borderRadius: 3,
    fontSize: "var(--pnv-fs-11)",
    fontWeight: 600,
    lineHeight: 1,
    whiteSpace: "nowrap",
    ...(tone === "warning"
      ? { border: "1px solid var(--pnv-warning-tag-border)", background: "var(--pnv-warning-tint)", color: "var(--pnv-warning-text-on-tint)" }
      : { border: "1px solid var(--pnv-danger-border)", background: "var(--pnv-danger-tint)", color: "var(--pnv-danger)" }),
  };
}

function baseName(path: string): string {
  return path.split("/").pop() || path;
}

export function DiagnosticPanel() {
  const diagnostics = useModelStore((s) => s.diagnostics) as Diagnostics | null;
  const filePath = useModelStore((s) => s.filePath);
  const source = useModelStore((s) => s.source);
  const starImportConverted = useModelStore((s) => s.starImportConverted);
  const activeComposition = useModelStore((s) => s.activeComposition);
  const focusedComposition = useModelStore((s) => s.focusedComposition);
  const focusPath = useModelStore((s) => s.focusPath);
  const compositionNames = useModelStore((s) => s.compositionNames);
  const compositionDisplayNames = useModelStore((s) => s.compositionDisplayNames);
  const modelError = useModelStore((s) => s.modelError);
  const modelErrorLine = useModelStore((s) => s.modelErrorLine);
  const graphIsStale = useModelStore((s) => s.graphIsStale);
  const lineMap = useModelStore((s) => s.lineMap);
  const badgeWords = useStatusBarWarningsStore((s) => s.style);
  const developerMode = useUIStore((s) => s.developerMode);
  // Open and closed here or from View ▸ Model diagnostics (#712): one state.
  const collapsed = !useMenuBarStore((s) => s.diagnosticsOpen);
  const setDiagnosticsOpen = useMenuBarStore((s) => s.setDiagnosticsOpen);
  const [showTiming, setShowTiming] = useState(false);
  const loadTiming = useLoadTimingStore((s) => s.last);

  // B8: a model that doesn't build (a SyntaxError included) keeps its bar and
  // its file watcher; only a file with nothing loaded yet has none.
  if (!filePath || (!diagnostics && !modelError)) return null;

  const built = compositionNames.length > 0;
  // B13: the code as it is doesn't build, whether nothing was ever built or
  // the graph on screen is the last version that did.
  const didntBuild = !!modelError && (!built || graphIsStale);
  // #605 decision 7: the counts are the viewed composition's, named by it.
  // #515: a composition's canonical display label (name=), not its variable.
  const viewKey = focusedComposition || activeComposition || compositionNames[0] || null;
  const viewLabel = focusedComposition
    ? focusPath[focusPath.length - 1]?.label || focusedComposition
    : (viewKey && compositionDisplayNames[viewKey]) || viewKey;
  const label = built && viewLabel ? viewLabel : baseName(filePath);
  const counts = built && diagnostics
    ? countsFor(diagnostics, viewKey) ?? { mechanismCount: diagnostics.mechanismCount, projectionCount: diagnostics.projectionCount }
    : null;

  const warnings = diagnostics?.warnings ?? [];
  const notices = diagnostics?.notices ?? [];
  // Notices are informational (e.g. function-scoped nodes are editable but
  // can't be Converted). They render calm/blue and must NOT flip the panel to
  // the yellow "issues" state — that wrongly reads as an error (#423 follow-up).
  const hasIssues = warnings.length > 0 || (diagnostics?.readOnlyVars.length ?? 0) > 0 || didntBuild;
  // #109: amber only for something to act on (a warning, a view-only node);
  // otherwise the bar is the toolbar's neutral grey — a model that loaded
  // cleanly, or one with only informational notices, needs no colour.
  const barColours = diagnosticsBarColours(hasIssues);
  const toggleTip = collapsed ? "Model diagnostics: click to unfold" : "Model diagnostics: click to fold";
  const allVars = diagnostics ? [...diagnostics.editableVars, ...diagnostics.readOnlyVars] : [];

  // One bar, open or closed (#638), of one height (B14). Only its toggle
  // answers a click and says so on hover (B1, B2): the file-watch status and
  // what is out of date are controls of their own.
  const bar = (
    <div
      className="diagnostics-collapsed-bar"
      data-testid="model-status-bar"
      data-tone={hasIssues ? "attention" : "neutral"}
      style={{
        height: STATUS_BAR_HEIGHT,
        boxSizing: "border-box",
        fontSize: "var(--pnv-fs-11)",
        color: "var(--pnv-text-muted)",
        display: "flex",
        alignItems: "stretch",
        gap: 8,
      }}
    >
      {/* #418: a real button, so the keyboard reaches it and it says whether
          it is open. It fills the bar, edge to edge in height, up to the
          file-watch status. */}
      <button
        type="button"
        className="diagnostics-toggle"
        data-testid="diagnostics-toggle"
        aria-expanded={!collapsed}
        aria-controls="pnv-model-diagnostics"
        onClick={() => setDiagnosticsOpen(collapsed)}
        data-tip={toggleTip}
      >
        <DisclosureArrow open={!collapsed} small />
        <span data-testid="status-bar-name" style={{ fontWeight: 600, color: "var(--pnv-text-body)", flexShrink: 0, maxWidth: "40%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {label}
        </span>
        {counts && <span data-role="counts">· {viewedCountsText(counts)}</span>}
        {didntBuild && (
          <span
            data-testid="diagnostics-build-failed"
            role="img"
            aria-label="Didn't build"
            data-tip="This model didn't build: click to see the error"
            style={badgeStyle("danger")}
          >
            Didn&rsquo;t build
          </span>
        )}
        {warnings.length > 0 && (
          <span
            data-testid="diagnostics-warning-count"
            role="img"
            aria-label={warningBadgeLabel(warnings.length)}
            data-tip={warningBadgeTip(warnings.length)}
            style={badgeStyle("warning")}
          >
            {warningBadgeText(warnings.length, badgeWords)}
          </span>
        )}
      </button>
      {/* #103: the file-watch status lives here, at the right end of the bar.
          #724: everything out of date, shown only while something is; it
          gives way (its names first) rather than move anything. */}
      <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", minWidth: 0, paddingRight: 6 }}>
        <OutOfDateSummary />
        <SyncIndicator />
      </span>
    </div>
  );

  const goTo = (line: number) => useModelStore.getState().setCursorTargetLine(line);

  // The bar stays the same element open and closed, so a keyboard user's
  // focus stays on the toggle; the tint and the lower edge wrap the bar and,
  // when open, the details below it.
  return (
    <div style={barColours}>
      {bar}
      {!collapsed && (
      <div
        id="pnv-model-diagnostics"
        data-testid="diagnostics-details"
        style={{ padding: "2px 12px 6px 30px", fontSize: "var(--pnv-fs-12)", display: "flex", flexDirection: "column", gap: 3 }}
      >
      {didntBuild && (
        <div data-testid="diagnostics-error" style={{ color: "var(--pnv-danger)", display: "flex", gap: 6, alignItems: "baseline" }}>
          <span>Didn&rsquo;t build: {modelError}</span>
          {modelErrorLine ? (
            <Button kind="link" data-testid="diagnostics-error-go" style={{ flexShrink: 0 }}
              onClick={() => useModelStore.getState().revealModelError()}>
              Go to line {modelErrorLine}
            </Button>
          ) : null}
        </div>
      )}

      {/* The whole file's totals (decision 7). */}
      {diagnostics && built && (
        <div data-testid="diagnostics-file-counts" style={{ color: "var(--pnv-text-secondary)" }}>
          <span>Whole file: {fileCountsText(diagnostics)}</span>
          {diagnostics.editableVars.length > 0 && (
            <span style={{ color: "var(--pnv-success)" }}> · {diagnostics.editableVars.length} editable</span>
          )}
          {diagnostics.readOnlyVars.length > 0 && (
            <span style={{ color: "var(--pnv-warning-text)" }}> · {diagnostics.readOnlyVars.length} view-only</span>
          )}
        </div>
      )}

      {/* Star import conversion notice */}
      {starImportConverted && (
        <div style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-primary-deep)", display: "flex", gap: 8, alignItems: "center" }}>
          <span>Auto-converted: <code>from psyneulink import *</code> → <code>import psyneulink as pnl</code></span>
          <UndoStarConversion />
        </div>
      )}

      {/* Informational notices — calm/blue, not an error */}
      {notices.map((n, i) => (
        <div
          key={`n${i}`}
          style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-primary-deep)", display: "flex", gap: 6, alignItems: "baseline" }}
        >
          <span aria-hidden style={{ flexShrink: 0 }}>ℹ</span>
          <span>{n}</span>
        </div>
      ))}

      {/* Warnings (B6, B7): text that reads at AA on the amber, and Go to
          line, a real button, when the warning names a variable as a whole
          word. Load-time warnings (a version mismatch, #879) name none. */}
      {warnings.map((w, i) => {
        const line = warningLine(w, allVars, lineMap);
        return (
          <div
            key={`w${i}`}
            data-testid="diagnostics-warning"
            style={{ color: "var(--pnv-warning-text-on-tint)", display: "flex", gap: 6, alignItems: "baseline" }}
          >
            <span aria-hidden style={{ flexShrink: 0 }}>⚠</span>
            <span>{w}</span>
            {line !== null && (
              <Button kind="link" data-testid="diagnostics-warning-go" style={{ flexShrink: 0 }} onClick={() => goTo(line)}>
                Go to line {line}
              </Button>
            )}
          </div>
        );
      })}

      {/* Convert / Revert buttons */}
      {diagnostics && !isStandardFormat(source) && (
        <div><ConvertButton filePath={filePath} /></div>
      )}
      {diagnostics && isStandardFormat(source) && (
        <div><RevertButton key={filePath} filePath={filePath} /></div>
      )}

      {/* The grey footer (decision 2): load time, PsyNeuLink, import style.
          The breakdown is for developers. */}
      {(loadTiming || diagnostics) && (
        <div data-testid="diagnostics-footer" style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-muted)", marginTop: 2 }}>
          {[
            loadTiming ? loadedInText(loadTiming.total) : null,
            diagnostics?.pnlVersion ? `PsyNeuLink ${diagnostics.pnlVersion}` : null,
            diagnostics?.importStyle && diagnostics.importStyle !== "unknown" ? `${diagnostics.importStyle} import` : null,
          ].filter(Boolean).join(" · ")}
          {loadTiming && developerMode && (
            <>
              <Button kind="link" onClick={() => setShowTiming((v) => !v)} style={{ marginLeft: 6 }}>
                {showTiming ? "hide breakdown" : "breakdown"}
              </Button>
              {showTiming && (
                <span style={{ marginLeft: 8, fontVariantNumeric: "tabular-nums" }}>
                  {loadTiming.backend?.introspect_ms != null && (
                    <>backend {Math.round(loadTiming.backend.introspect_ms)} ms · </>
                  )}
                  network {Math.round(loadTiming.api)} ms · parse {Math.round(loadTiming.parse)} ms · build{" "}
                  {Math.round(loadTiming.build)} ms · paint {Math.round(loadTiming.paint)} ms
                </span>
              )}
            </>
          )}
        </div>
      )}
      </div>
      )}
    </div>
  );
}

function RevertButton({ filePath }: { filePath: string }) {
  const addNotification = useNotificationStore((s) => s.addNotification);
  const [backupExists, setBackupExists] = useState<boolean | null>(null);
  const [asking, setAsking] = useState(false);
  const [reverting, setReverting] = useState(false);

  const backupPath = filePath.replace(/\.py$/, ".original.py");

  // Check if a backup file actually exists before showing the button
  useEffect(() => {
    fetch("/api/model/file-exists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file_path: backupPath }),
    })
      .then((r) => r.json())
      .then((data) => setBackupExists(data.exists))
      .catch(() => setBackupExists(false));
  }, [backupPath]);

  if (!backupExists) return null;

  const revert = async () => {
    setAsking(false);
    setReverting(true);
    try {
      // The backup is read in the replacement's turn, not before it: another
      // model opened meanwhile would otherwise be the one written over.
      const done = await replaceCode("Reverted to the original", async (path, base) => {
        const resp = await postJson("/api/model/load", { file_path: backupPath });
        if (!resp.ok) throw new Error("No backup found (.original.py). The original was not preserved.");
        const { source } = await resp.json();
        return postJson("/api/model/save-source", { file_path: path, source, base_source: base, ...modelViewOptions() }); // #431
      });
      if (done.ok) addNotification("success", "Reverted to original format. Undo brings back the code you had.");
      else addNotification("error", `Couldn't revert to the original: ${done.reason}`);
    } catch (e) {
      addNotification("error", `Couldn't revert to the original: ${e instanceof Error ? e.message : e}`);
    } finally {
      setReverting(false);
    }
  };

  return (
    <>
      <Button
        kind="secondary"
        size="tall"
        disabled={reverting}
        onClick={() => (hasUnsavedCode() ? setAsking(true) : void revert())}
        style={{ marginTop: 6 }}
        data-tip="Restore the original file from before conversion (.original.py backup)"
      >
        Revert to Original
      </Button>
      {asking && (
        <ReplaceCodeDialog
          title="Revert to the original?"
          becomes="the original, from before it was converted to the standard format"
          confirm="Revert to Original"
          onConfirm={() => void revert()}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
}

function postJson(url: string, body: object): Promise<Response> {
  return fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

/** Take back the conversion of `from psyneulink import *`, which opening the file made. */
function UndoStarConversion() {
  const addNotification = useNotificationStore((s) => s.addNotification);
  const [asking, setAsking] = useState(false);
  const [undoing, setUndoing] = useState(false);

  const undo = async () => {
    setAsking(false);
    setUndoing(true);
    const done = await replaceCode("Took back the import conversion", (path, base) =>
      postJson("/api/model/undo-star-convert", { file_path: path, base_source: base, ...modelViewOptions() }), // #431
    );
    setUndoing(false);
    if (done.ok) {
      useModelStore.setState({ starImportConverted: false });
      addNotification("info", "Reverted to original star import style. Undo brings back the code you had.");
    } else {
      addNotification("error", `Couldn't take back the import conversion: ${done.reason}`);
    }
  };

  return (
    <>
      <button
        data-testid="undo-star-conversion"
        disabled={undoing}
        onClick={() => (hasUnsavedCode() ? setAsking(true) : void undo())}
        style={{
          fontSize: "var(--pnv-fs-10)", padding: "1px 6px", border: "1px solid var(--pnv-primary-tint-border)",
          borderRadius: 3, background: "var(--pnv-primary-tint)", color: "var(--pnv-primary-deep)",
          cursor: "pointer", flexShrink: 0,
        }}
      >
        Undo
      </button>
      {asking && (
        <ReplaceCodeDialog
          title="Take back the import conversion?"
          becomes="the file as it was when it was opened, with from psyneulink import *"
          confirm="Take it back"
          onConfirm={() => void undo()}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
}

/**
 * Convert to Standard Format, with its confirmation. In the diagnostics
 * panel, and since #523 in the model card and the format tag's note too
 * (`compact`). Not offered for a file that is read only, whatever the reason
 * (#599): the server would refuse it after the question.
 */
export function ConvertButton({
  filePath,
  compact = false,
  testId,
  onDone,
}: {
  filePath: string;
  compact?: boolean;
  testId?: string;
  /** The model card closes when this is done: it would cover the message, or the Save dialog. */
  onDone?: () => void;
}) {
  const access = useModelAccess();
  const [converting, setConverting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // What the converted model couldn't keep, when that is why it wasn't (#806).
  const [loses, setLoses] = useState<string[] | null>(null);
  // The code was changed while the two were compared, so that list is about
  // the code as it was when Convert was chosen (#834).
  const [losesIsOld, setLosesIsOld] = useState(false);
  // More about the check itself: a model that reads its own file (#834).
  const [losesNote, setLosesNote] = useState<string | null>(null);
  const unsaved = useModelStore((s) => s.source !== s.savedSource);
  // The confirmation closes the shared ways (#1289): ×, Escape, click outside, Cancel.
  const close = () => {
    setConfirmOpen(false);
    setLoses(null);
  };
  useDismiss(confirmOpen, close);
  const addNotification = useNotificationStore((s) => s.addNotification);

  const doConvert = async () => {
    setConfirmOpen(false);
    setLoses(null);
    setConverting(true);
    const checked = useModelStore.getState().source;
    try {
      // Code typed and not saved goes in the file first, as for any edit (#784).
      const edit = await editModel("/api/model/convert", { backup: true }, { step: "Converted to standard format" });
      if (edit.ok) {
        addNotification("success", `Converted to the standard format. ${edit.reply.compared ?? ""} Your original is kept as .original.py: Revert to Original brings it back.`);
        onDone?.();
      } else if (Array.isArray(edit.detail?.loses)) {
        setLoses(edit.detail.loses);
        setLosesIsOld(useModelStore.getState().source !== checked);
        setLosesNote(typeof edit.detail.note === "string" ? edit.detail.note : null);
        setConfirmOpen(true);
      } else if (!edit.replaced) {
        addNotification("error", `Conversion failed: ${edit.reason}`);
      }
    } catch (e) {
      addNotification("error", `Conversion failed: ${e}`);
    } finally {
      setConverting(false);
    }
  };

  if (!access.known) return null;
  // Not changed where it is: a converted copy instead (#806).
  if (access.readOnly) {
    return (
      <Button
        kind="secondary"
        size={compact ? "slim" : "tall"}
        data-testid={testId ? `${testId}-copy` : "convert-copy"}
        data-closes-model-card
        onClick={() => requestSaveCopy({ convert: true })}
        style={compact ? undefined : { marginTop: 6 }}
      >
        Save a converted copy as…
      </Button>
    );
  }
  // In the person's own PsyNeuLink checkout: Convert changes PsyNeuLink's own file.
  const checkout = access.editingPsyNeuLink ? abbreviateHome(access.checkoutRoot ?? "") : null;
  return (
    <>
      <Button
        kind="secondary"
        size={compact ? "slim" : "tall"}
        data-testid={testId}
        onClick={() => setConfirmOpen(true)}
        disabled={converting}
        style={compact ? undefined : { marginTop: 6 }}
      >
        {converting ? "Converting…" : "Convert to Standard Format"}
      </Button>

      {/* Confirmation modal */}
      {confirmOpen && (
        <div
          style={{
            position: "fixed", inset: 0, bottom: DIALOG_SCRIM_BOTTOM, background: "var(--pnv-scrim)",
            display: "flex", alignItems: "center", justifyContent: "center", zIndex: 10000,
          }}
          onClick={close}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="convert-confirm-title"
            data-testid="convert-confirm-dialog"
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "var(--pnv-surface)", borderRadius: 12, display: "flex", flexDirection: "column", overflow: "hidden",
              // Wider with three buttons, so they stay on one line.
              maxWidth: checkout !== null && !loses ? 540 : 440, width: "90%", boxShadow: "var(--pnv-shadow-dialog)",
            }}
          >
            <DialogHeader
              title={loses ? "Not converted" : "Convert to Standard Format?"}
              titleId="convert-confirm-title"
              onClose={close}
            />
            <div style={{ padding: "14px 28px 24px" }}>
            <div
              data-testid="convert-confirm-text"
              style={{ fontSize: "var(--pnv-fs-13)", color: "var(--pnv-text-secondary)", lineHeight: 1.6, marginBottom: 16 }}
            >
              {loses ? (
                <>
                  Your file is as it was. The converted model wouldn't be the same as this one. It can't keep:
                  <ul style={{ margin: "8px 0 0", paddingLeft: 20 }}>
                    {loses.map((line) => <li key={line}>{line}</li>)}
                  </ul>
                  {losesNote && (
                    <div data-testid="convert-loses-note" style={{ marginTop: 12 }}>{losesNote}</div>
                  )}
                  {losesIsOld && (
                    <div data-testid="convert-loses-is-old" style={{ marginTop: 12 }}>
                      You changed the code while it was being checked, so this is about the code as it was when you
                      chose Convert. Check again to convert the code as it is now.
                    </div>
                  )}
                </>
              ) : (
                <>
                  {checkout !== null && (
                    <div
                      data-testid="convert-checkout-warning"
                      role="alert"
                      style={{
                        marginBottom: 12, padding: "10px 12px", borderRadius: 6, lineHeight: 1.45,
                        border: "1px solid var(--pnv-warning-border)", background: "var(--pnv-warning-tint)",
                        color: "var(--pnv-warning-text-on-tint)",
                      }}
                    >
                      This file is inside your PsyNeuLink checkout{checkout ? <> at <code>{checkout}</code></> : null}.
                      Converting changes PsyNeuLink&rsquo;s own file there. To leave it as it is, save a converted
                      copy instead.
                    </div>
                  )}
                  This adds PsyNeuView's header at the top of your file, and section headings: Mechanisms, Projections
                  and Compositions. Your code, comments and functions stay as they are.
                  <br /><br />
                  PsyNeuView first checks that the model is still the same, and runs both versions briefly. If they
                  differ, it changes nothing and says why. Your original is kept as <code>.original.py</code>, and
                  Revert to Original brings it back.
                  {unsaved && (
                    <div style={{ marginTop: 14 }}>Your changes that aren't saved yet are saved first.</div>
                  )}
                </>
              )}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "flex-end" }}>
              {loses ? (
                losesIsOld ? (
                  <>
                    <Button kind="secondary" onClick={close}>Close</Button>
                    <Button kind="primary" onClick={doConvert}>Check again</Button>
                  </>
                ) : (
                  <Button kind="primary" onClick={close}>Close</Button>
                )
              ) : (
                <>
                  <Button kind="secondary" onClick={close}>
                    Cancel
                  </Button>
                  {checkout !== null && (
                    <Button
                      kind="secondary"
                      data-testid="convert-copy-instead"
                      onClick={() => {
                        close();
                        onDone?.();
                        requestSaveCopy({ convert: true });
                      }}
                    >
                      Save a converted copy instead
                    </Button>
                  )}
                  <Button kind="primary" onClick={doConvert}>
                    Convert
                  </Button>
                </>
              )}
            </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
