// Model-level control for where a model's sidecar files physically live (#933):
// laterally beside the `.py`, or tucked into a hidden `.psyneuview/` dot-folder.
//
// This is a *different axis* from the layout/label variant pickers: those choose
// which arrangement you're viewing (and a model can have many), while this is a
// single per-model choice of *where on disk* all of those files sit — they move
// together. It lives beside the variant pickers but is deliberately its own
// control so the two concepts don't read as one.

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useModelStore } from "@/stores/modelStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { LOCATION_LABEL, defaultHint, willMoveFiles } from "@/utils/sidecarPlacement";
import { useDismiss } from "@/components/common/dialog/useDismiss";
import { Z_MENU } from "@/constants/zLayers";
import { useDropdownInWindow } from "@/components/common/useMenuInWindow";

/**
 * Where this model's side files are kept on disk. A row of the model card
 * since #606 (it was the editor header's "Files:"); `inCard` leaves out the
 * label, which the card's row gives.
 */
export function SidecarPlacementPicker({ inCard = false }: { inCard?: boolean } = {}) {
  const filePath = useModelStore((s) => s.filePath);
  const sidecars = useModelStore((s) => s.sidecars);
  const setPlacement = useModelStore((s) => s.setPlacement);
  const addNotification = useNotificationStore((s) => s.addNotification);

  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // #606 B9: the menu is drawn in document.body, kept inside the window, so a
  // narrow editor pane no longer cuts it off.
  const menuPos = useDropdownInWindow(open, buttonRef, menuRef);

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

  // Placement isn't user-selectable for a managed clone (its companions are
  // already redirected out of tree), so the control simply doesn't appear.
  if (!filePath || !sidecars || sidecars.placement.managed) return null;
  const placement = sidecars.placement;

  const choose = (value: "lateral" | "dotfolder" | "inherit") => {
    setOpen(false);

    // No-op if it's already the active choice.
    const alreadySelected =
      value === "inherit" ? placement.perModel === null : value === placement.perModel;
    if (alreadySelected) return;

    // A concrete location that differs from where the files currently are will
    // relocate them on disk — confirm first.
    const willMove = willMoveFiles(placement, value);
    if (willMove) {
      const dest =
        value === "lateral"
          ? "beside your .py file"
          : "into a hidden .psyneuview/ folder";
      if (
        !window.confirm(
          `Move this model's side files ${dest}? Its layout and element names files are moved on disk.`,
        )
      ) {
        return;
      }
    }

    (async () => {
      try {
        const migration = await setPlacement(value);
        if (migration?.conflicts?.length) {
          addNotification(
            "error",
            `Placement changed, but ${migration.conflicts.length} file(s) already existed at the destination and were left in place: ${migration.conflicts.join(", ")}`,
          );
        } else if (migration?.moved.length) {
          addNotification("success", `Moved ${migration.moved.length} side file${migration.moved.length === 1 ? "" : "s"}.`);
        }
      } catch (e: any) {
        addNotification("error", e?.message || "Couldn't change where the side files are kept");
      }
    })();
  };

  const inheriting = placement.perModel === null;


  return (
    <div ref={rootRef} style={{ position: "relative", display: "inline-block", maxWidth: "100%", minWidth: 0 }}>
      <button
        data-testid="sidecar-placement-button"
        ref={buttonRef}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        data-tip="Where this model's side files (its layouts and element names) are kept on disk"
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
          // #111: in a pane too narrow for the whole label (bigger text), the
          // location shortens with an ellipsis rather than running off the
          // pane's edge, where the divider clips it.
          maxWidth: "100%",
          minWidth: 0,
          whiteSpace: "nowrap",
          // In the model card, the 24 px every card button has (#599).
          ...(inCard ? { minHeight: 24, boxSizing: "border-box" as const } : {}),
        }}
      >
        {!inCard && <span style={{ color: "var(--pnv-text-faint)", flexShrink: 0 }}>Side files:</span>}
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>{LOCATION_LABEL[placement.effective]}</span>
        {inheriting && <span style={{ color: "var(--pnv-text-faint)", fontSize: "var(--pnv-fs-9)" }}>(default)</span>}
        <span style={{ color: "var(--pnv-text-faint)", fontSize: "var(--pnv-fs-9)" }}>▾</span>
      </button>
      {open && createPortal(
        <div
          ref={menuRef}
          role="menu"
          data-testid="sidecar-placement-menu"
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
            minWidth: 240,
            padding: "4px 0",
          }}
        >
          <div
            style={{
              padding: "3px 12px 5px",
              fontSize: "var(--pnv-fs-10)",
              textTransform: "uppercase",
              letterSpacing: 0.4,
              color: "var(--pnv-text-faint)",
            }}
          >
            Side files — this model
          </div>
          <PlacementRow
            selected={placement.perModel === "lateral"}
            onClick={() => choose("lateral")}
            label="Beside the .py"
            hint="visible next to your model"
          />
          <PlacementRow
            selected={placement.perModel === "dotfolder"}
            onClick={() => choose("dotfolder")}
            label="Hidden .psyneuview/ folder"
            hint="in a hidden folder beside your model"
          />
          <PlacementRow
            selected={inheriting}
            onClick={() => choose("inherit")}
            label="Use default"
            hint={`follows the global default${defaultHint(placement)}`}
          />
        </div>,
        document.body,
      )}
    </div>
  );
}

function PlacementRow({
  selected,
  onClick,
  label,
  hint,
}: {
  selected: boolean;
  onClick: () => void;
  label: string;
  hint: string;
}) {
  return (
    <button
      onClick={onClick}
      data-tip={hint}
      // Repeated row, so hover is a CSS class rather than onMouseEnter state
      // (#845): mutating a shared inline style leaves stale backgrounds behind
      // on re-render. See docs/ui-interaction-conventions.md.
      className="placement-row"
      style={{
        display: "flex",
        alignItems: "baseline",
        gap: 6,
        width: "100%",
        textAlign: "left",
        border: "none",
        background: "none",
        cursor: "pointer",
        padding: "4px 12px",
        fontSize: "var(--pnv-fs-12)",
        color: "var(--pnv-text-body)",
      }}
    >
      <span style={{ width: 12, color: "var(--pnv-primary)" }}>{selected ? "◉" : "○"}</span>
      <span>{label}</span>
      <span style={{ fontSize: "var(--pnv-fs-10)", color: "var(--pnv-text-faint)" }}>{hint}</span>
    </button>
  );
}
