/**
 * Graph Style ▾ (#863): the graph's colors, arrows and spacing, in a pop-up
 * panel under its button in the bar above the graph, beside Advanced Graph
 * View Options ▾. It was the Style tab in the lower panel; it moved here
 * because it changes how the graph looks, like the bar's other controls.
 *
 * The panel's body is GraphStylePanel, unchanged: the same controls, in the
 * same groups and order, at the same sizes. Colors still apply with Apply;
 * the arrow and spacing controls apply live.
 *
 * It behaves like Advanced Graph View Options ▾ (docs/dialog-inventory.md):
 * persistent while you change things, closed by its button, Escape
 * (useDismiss), a click outside and the × in its header. It is position:
 * fixed under its button, so the graph pane's edges don't clip it, and its
 * body scrolls when the window is short.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DialogHeader } from "@/components/common/dialog/DialogHeader";
import { useDismiss } from "@/components/common/dialog/useDismiss";
import { toggleColours } from "@/components/common/toolbarStyles";
import { Z_MENU } from "@/constants/zLayers";
import { GraphStylePanel } from "./GraphStylePanel";

/** Wide enough that each Settings link stays on one line, as in the Style tab. */
const WIDTH = 460;
const MARGIN = 8;

interface Placement {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

/** Under the button, its right edge on the button's, kept inside the window. */
function place(button: DOMRect): Placement {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(WIDTH, vw - 2 * MARGIN);
  const top = button.bottom + 4;
  const left = Math.max(MARGIN, Math.min(button.right - width, vw - width - MARGIN));
  return { top, left, width, maxHeight: Math.max(160, vh - top - MARGIN) };
}

export function GraphStyleMenu() {
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const close = useCallback(() => {
    setOpen(false);
    buttonRef.current?.focus();
  }, []);

  // Escape closes it through the shared stack (#1289).
  useDismiss(open, close);

  // A click outside closes it; a click inside does not. In the capture phase,
  // as for Advanced Graph View Options: the canvas stops a mousedown on the
  // pane from bubbling.
  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (ref.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick, true);
    return () => document.removeEventListener("mousedown", onDocClick, true);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      if (buttonRef.current) setPlacement(place(buttonRef.current.getBoundingClientRect()));
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [open]);

  // Opening moves the focus into the panel, so Tab reaches its controls next.
  const shown = open && placement !== null;
  useEffect(() => {
    if (shown) panelRef.current?.focus({ preventScroll: true });
  }, [shown]);

  return (
    <div ref={ref} style={{ position: "relative", display: "inline-block" }}>
      <button
        ref={buttonRef}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        style={{
          fontSize: "var(--pnv-fs-11)",
          padding: "3px 8px",
          ...toggleColours(open),
          borderRadius: 4,
          cursor: "pointer",
          fontWeight: open ? 600 : 400,
          whiteSpace: "nowrap",
        }}
        data-tip="Role and line colors, arrowheads, and spacing"
        data-testid="graph-style-button"
      >
        Graph Style {"▾"}
      </button>
      {open &&
        placement &&
        // In document.body, as Advanced Graph View Options is, so the panel
        // dividers are never drawn across it.
        createPortal(
          <div
            ref={panelRef}
            tabIndex={-1}
            role="dialog"
            aria-labelledby="graph-style-title"
            data-testid="graph-style-menu"
            style={{
              position: "fixed",
              top: placement.top,
              left: placement.left,
              width: placement.width,
              maxHeight: placement.maxHeight,
              zIndex: Z_MENU,
              outline: "none",
              background: "var(--pnv-surface)",
              border: "1px solid var(--pnv-border)",
              borderRadius: 6,
              boxShadow: "var(--pnv-shadow-popover)",
              display: "flex",
              flexDirection: "column",
              textAlign: "left",
            }}
          >
            <DialogHeader title="Graph Style" titleId="graph-style-title" compact onClose={close} />
            <div style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
              {/* A link to Settings closes the menu first, as in Advanced Graph View Options. */}
              <GraphStylePanel onOpenSettings={() => setOpen(false)} />
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
