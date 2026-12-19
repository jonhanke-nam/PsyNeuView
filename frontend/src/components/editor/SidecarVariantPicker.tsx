// Variant picker for one sidecar kind — layout (.pnlview.json) or element
// names (.elements.yaml; .labels.yaml before #459, still read). Drives the ordered, named-variant list from #483: shows the
// active variant, lets the user switch it (re-applying to the canvas/labels),
// and add / duplicate / rename / delete / reorder / search by name. Renders
// `missing` entries (in the index but file gone) distinctly.

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useModelStore } from "@/stores/modelStore";
import { useNotificationStore } from "@/stores/notificationStore";
import {
  createVariant,
  deleteVariant,
  duplicateVariant,
  renameVariant,
  reorderVariants,
  saveLayoutVariant,
  saveLabelsVariant,
  type SidecarKind,
} from "@/utils/sidecarApi";
import {
  autoLayoutPositions,
  labelsSeedFromNodes,
  layoutPositionsFromNodes,
} from "@/utils/sidecarSeed";
import type { ModelLabels } from "@/utils/labels";
import { useDismiss } from "@/components/common/dialog/useDismiss";
import { Z_MENU } from "@/constants/zLayers";
import { useDropdownInWindow } from "@/components/common/useMenuInWindow";

const KIND_LABEL: Record<SidecarKind, string> = {
  layout: "Layout",
  // #459: "Element names", not "Labels": PsyNeuLink's labels own that word.
  settings: "Element names",
};

/** What the files are called in the menu's words. */
const FILE_WORDS: Record<SidecarKind, string> = {
  layout: "layout",
  settings: "element names file",
};

/**
 * The reserved unsuffixed file is "Default" on disk and in the index; the
 * interface calls the element names one "Main" (#606), so "Default" never
 * reads as a setting's default.
 */
export function shownName(kind: SidecarKind, name: string): string {
  return kind === "settings" && name === "Default" ? "Main" : name;
}

/**
 * `inCard`: drawn as a row of the model card (#606), whose row name says
 * what it is, so the button shows only the file's name.
 */
export function SidecarVariantPicker({ kind, inCard = false }: { kind: SidecarKind; inCard?: boolean }) {
  const filePath = useModelStore((s) => s.filePath);
  const sidecars = useModelStore((s) => s.sidecars);
  const switchVariant = useModelStore((s) => s.switchVariant);
  const refreshSidecars = useModelStore((s) => s.refreshSidecars);
  const applyLayoutPositions = useModelStore((s) => s.applyLayoutPositions);
  const setModelLabels = useModelStore((s) => s.setModelLabels);
  const addNotification = useNotificationStore((s) => s.addNotification);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // #606 B9: the menu is drawn in document.body, kept inside the window, so a
  // narrow editor pane no longer cuts it off.
  const menuPos = useDropdownInWindow(open, buttonRef, menuRef);

  // #606 B11: a search left over from the last time the menu was open
  // could hide every file, with no search box shown to clear it.
  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);
  // Escape closes the menu through the shared stack (#1289).
  useDismiss(open, () => setOpen(false));

  if (!filePath || !sidecars) return null;

  const variants = kind === "layout" ? sidecars.layouts : sidecars.settings;
  const activeName = kind === "layout" ? sidecars.activeLayout : sidecars.activeSetting;
  const names = variants.map((v) => v.name);

  // Run a mutation then refresh the merged view; surface failures as toasts
  // (the backend maps bad names / collisions to HTTP 400 with a message).
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await refreshSidecars();
    } catch (e: any) {
      addNotification("error", e?.message || `Couldn't change the ${FILE_WORDS[kind]}`);
    }
  };

  const onSwitch = (name: string) => {
    setOpen(false);
    run(() => switchVariant(kind, name));
  };

  // Seed (or overwrite) a variant's file from current model state. `variant`
  // undefined targets the unsuffixed Default sidecar. `useAutoLayout` re-snaps
  // layout to a fresh dagre pass (reset) vs. keeping the on-screen positions
  // (add). `applyToCanvas` re-applies the seed to the live view when the
  // variant the user is touching is the active one.
  const seedVariant = async (
    variant: string | undefined,
    useAutoLayout: boolean,
    applyToCanvas: boolean,
  ) => {
    if (!filePath) return;
    const { nodes, edges } = useModelStore.getState();
    if (kind === "layout") {
      const positions = useAutoLayout
        ? autoLayoutPositions(nodes, edges)
        : layoutPositionsFromNodes(nodes);
      await saveLayoutVariant(filePath, positions, variant);
      if (applyToCanvas) applyLayoutPositions(positions);
    } else {
      const labels = labelsSeedFromNodes(nodes);
      if (Object.keys(labels).length === 0) {
        throw new Error("No labelable ports in the current model");
      }
      await saveLabelsVariant(filePath, labels, variant);
      if (applyToCanvas) setModelLabels(labels as unknown as ModelLabels);
    }
  };

  const hasMain = variants.some((v) => v.name === "Default" && !v.missing);
  const onAdd = () => {
    const input = window.prompt(
      hasMain || kind === "layout"
        ? `Name for the new ${FILE_WORDS[kind]}:`
        : `Name for the new ${FILE_WORDS[kind]} (leave blank for the main one):`,
      "",
    );
    if (input === null) return; // cancelled
    const name = input.trim();
    // #606 B8: a blank name made (or overwrote, without asking) the main file.
    if ((name === "" || name === "Default" || name === "Main") && hasMain) {
      addNotification("info", `Give the new ${FILE_WORDS[kind]} a name: the main one already exists.`);
      return;
    }
    if (name === "" && kind === "layout") return;
    run(async () => {
      if (name === "" || name === "Default" || name === "Main") {
        // Blank → create/seed the conventional unsuffixed Default sidecar
        // ("Default" is reserved, so it can't go through createVariant).
        await seedVariant(undefined, false, true);
      } else {
        await createVariant(filePath, kind, name);
        await seedVariant(name, false, true);
      }
    });
  };

  const onReset = (name: string) => {
    if (
      !window.confirm(
        `Reset the ${FILE_WORDS[kind]} "${shownName(kind, name)}" from the model as it is now? This replaces what is in it.`,
      )
    )
      return;
    const variant = name === "Default" ? undefined : name;
    run(() => seedVariant(variant, kind === "layout", name === activeName));
  };

  const onDuplicate = (name: string) => {
    const to = window.prompt(`Copy "${shownName(kind, name)}" as:`, `${shownName(kind, name)}-copy`)?.trim();
    if (!to) return;
    run(() => duplicateVariant(filePath, kind, name, to));
  };

  const onRename = (name: string) => {
    const to = window.prompt(`Rename "${shownName(kind, name)}" to:`, name)?.trim();
    if (!to || to === name) return;
    run(() => renameVariant(filePath, kind, name, to));
  };

  const onDelete = (name: string) => {
    if (!window.confirm(`Delete the ${FILE_WORDS[kind]} "${shownName(kind, name)}"? This removes its file.`)) return;
    const wasActive = name === activeName;
    run(async () => {
      const view = await deleteVariant(filePath, kind, name);
      // #606 B12: the one deleted was in use; what is in use now is applied,
      // so the graph (or the names) no longer show the deleted file.
      const next = (view as { activeLayout?: string | null; activeSetting?: string | null } | null) ?? null;
      const now = kind === "layout" ? next?.activeLayout : next?.activeSetting;
      if (wasActive && now) await switchVariant(kind, now);
    });
  };

  const onMove = (name: string, dir: -1 | 1) => {
    const i = names.indexOf(name);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= names.length) return;
    const next = [...names];
    [next[i], next[j]] = [next[j], next[i]];
    run(() => reorderVariants(filePath, kind, next));
  };

  const searching = variants.length > 5 && query !== "";
  const filtered = searching
    ? variants.filter((v) => v.name.toLowerCase().includes(query.toLowerCase()))
    : variants;

  // #606 B10: no file yet is said so, rather than naming one that isn't there.
  const present = variants.filter((v) => !v.missing);
  const buttonLabel = present.length === 0 ? "None yet" : shownName(kind, activeName ?? "Default");

  return (
    <div ref={rootRef} style={{ position: "relative", display: "inline-block" }}>
      <button
        data-testid="sidecar-variant-button"
        ref={buttonRef}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        style={{
          fontSize: "var(--pnv-fs-11)",
          fontFamily: "var(--pnv-font-mono)",
          padding: "2px 8px",
          border: "1px solid var(--pnv-border)",
          borderRadius: 3,
          background: "var(--pnv-surface)",
          color: "var(--pnv-text-body)",
          cursor: "pointer",
          display: "inline-flex",
          gap: 5,
          alignItems: "center",
          // In the model card, the 24 px every card button has (#599).
          ...(inCard ? { minHeight: 24, boxSizing: "border-box" as const } : {}),
        }}
        data-tip={
          kind === "layout"
            ? "Choose, add, rename or delete this model's saved layouts"
            : "Choose, add, rename or delete this model's element names files: the names given to the elements of its ports' values"
        }
      >
        {!inCard && <span style={{ color: "var(--pnv-text-faint)" }}>{KIND_LABEL[kind]}:</span>}
        <span>{buttonLabel}</span>
        <span style={{ color: "var(--pnv-text-faint)", fontSize: "var(--pnv-fs-9)" }}>▾</span>
      </button>
      {open && createPortal(
        <div
          ref={menuRef}
          role="menu"
          data-testid="sidecar-variant-menu"
          // In the model card: a click here is not a click outside the card.
          data-model-card-menu
          style={{
            position: "fixed",
            top: menuPos?.top ?? 0,
            left: menuPos?.left ?? 0,
            visibility: menuPos ? "visible" : "hidden",
            // What it inherited from the editor header, before it moved to body.
            fontSize: "var(--pnv-fs-11)",
            color: "var(--pnv-text-hint)",
            background: "var(--pnv-surface)",
            border: "1px solid var(--pnv-border-light)",
            borderRadius: 6,
            boxShadow: "var(--pnv-shadow-popover)",
            zIndex: Z_MENU,
            minWidth: 220,
            padding: "4px 0",
          }}
        >
          {variants.length > 5 && (
            <div style={{ padding: "4px 8px" }}>
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search…"
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  fontSize: "var(--pnv-fs-11)",
                  padding: "3px 6px",
                  border: "1px solid var(--pnv-border-light)",
                  borderRadius: 3,
                }}
              />
            </div>
          )}
          <div style={{ maxHeight: 260, overflowY: "auto" }}>
            {filtered.map((v) => {
              const isActive = v.name === activeName;
              return (
                <div
                  key={v.name}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "3px 8px",
                    background: isActive ? "var(--pnv-primary-tint)" : "none",
                  }}
                >
                  <span style={{ width: 10, color: "var(--pnv-primary)" }}>{isActive ? "●" : ""}</span>
                  <button
                    onClick={() => !v.missing && onSwitch(v.name)}
                    disabled={v.missing}
                    data-tip={v.missing ? "Its file is missing, so it can't be used" : "Use this one"}
                    style={{
                      flex: 1,
                      textAlign: "left",
                      border: "none",
                      background: "none",
                      cursor: v.missing ? "not-allowed" : "pointer",
                      fontSize: "var(--pnv-fs-12)",
                      fontFamily: "var(--pnv-font-mono)",
                      color: v.missing ? "var(--pnv-danger)" : "var(--pnv-text-body)",
                    }}
                  >
                    {shownName(kind, v.name)}
                    {v.missing && <span style={{ fontStyle: "italic" }}> (missing)</span>}
                  </button>
                  <RowBtn title="Move up" onClick={() => onMove(v.name, -1)}>↑</RowBtn>
                  <RowBtn title="Move down" onClick={() => onMove(v.name, 1)}>↓</RowBtn>
                  {!v.missing && (
                    <RowBtn title="Reset to defaults" onClick={() => onReset(v.name)}>↺</RowBtn>
                  )}
                  {/* #606 B13: the main file keeps its name; Rename was offered, then refused. */}
                  {v.name !== "Default" && <RowBtn title="Rename" onClick={() => onRename(v.name)}>✎</RowBtn>}
                  <RowBtn title="Copy" onClick={() => onDuplicate(v.name)}>⧉</RowBtn>
                  <RowBtn title="Delete" onClick={() => onDelete(v.name)}>✕</RowBtn>
                </div>
              );
            })}
            {/* #606 B10: "No matches" only for a search that found nothing. */}
            {filtered.length === 0 && (
              <div data-testid="sidecar-variant-empty" style={{ padding: "6px 12px", fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-faint)" }}>
                {searching ? "No matches" : `No ${FILE_WORDS[kind]} yet`}
              </div>
            )}
          </div>
          <div style={{ borderTop: "1px solid var(--pnv-border-faint)", marginTop: 4 }}>
            <button
              onClick={onAdd}
              style={{
                display: "block",
                width: "100%",
                textAlign: "left",
                padding: "6px 12px",
                border: "none",
                background: "none",
                cursor: "pointer",
                fontSize: "var(--pnv-fs-12)",
                color: "var(--pnv-primary)",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "var(--pnv-primary-tint)")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "none")}
            >
              + New {FILE_WORDS[kind]}…
            </button>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

function RowBtn({ title, onClick, children }: { title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      data-tip={title}
      aria-label={title}
      onClick={onClick}
      style={{
        border: "none",
        background: "none",
        cursor: "pointer",
        fontSize: "var(--pnv-fs-11)",
        color: "var(--pnv-text-hint)",
        padding: "0 2px",
        lineHeight: 1,
      }}
      onMouseEnter={(e) => (e.currentTarget.style.color = "var(--pnv-primary)")}
      onMouseLeave={(e) => (e.currentTarget.style.color = "var(--pnv-text-hint)")}
    >
      {children}
    </button>
  );
}
