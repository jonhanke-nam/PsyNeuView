/**
 * The value pill's hover detail (#336), drawn over the whole window (#609 B4).
 *
 * It used to hang under the pill inside the node, so the canvas cut it off
 * when the node sat near the canvas's foot: on Stroop With Labels no hover
 * appeared at all. Now it is drawn at the window's level from the pill's box,
 * below the pill, or above it when there is no room below, and kept inside
 * the window, like the app's own tooltip (AppTooltip). Pointer-events none:
 * it never takes the mouse from the pill.
 */

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Z_MENU } from "@/constants/zLayers";

const GAP = 6;
const MARGIN = 8;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Where the tooltip's top left goes: centred under `anchor`, or over it when
 * it would run past the window's foot, and slid in from the window's sides.
 */
export function placePillTooltip(
  anchor: Box,
  size: { w: number; h: number },
  view: { w: number; h: number },
): { left: number; top: number; above: boolean } {
  const centre = (anchor.left + anchor.right) / 2;
  const left = Math.max(MARGIN, Math.min(centre - size.w / 2, view.w - size.w - MARGIN));
  const below = anchor.bottom + GAP;
  const above = below + size.h > view.h - MARGIN && anchor.top - GAP - size.h >= MARGIN;
  return { left, top: above ? anchor.top - GAP - size.h : below, above };
}

export function ValuePillTooltip({ anchor, testId, children }: { anchor: DOMRect; testId?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number; above: boolean } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setAt(
      placePillTooltip(anchor, { w: el.offsetWidth, h: el.offsetHeight }, { w: window.innerWidth, h: window.innerHeight }),
    );
  }, [anchor]);
  return createPortal(
    <div
      ref={ref}
      data-testid={testId}
      data-placed={at ? (at.above ? "above" : "below") : undefined}
      style={{
        position: "fixed",
        left: at?.left ?? 0,
        top: at?.top ?? 0,
        visibility: at ? "visible" : "hidden",
        background: "var(--pnv-tooltip-bg)",
        color: "var(--pnv-on-primary)",
        padding: "6px 10px",
        borderRadius: 4,
        fontSize: "var(--pnv-fs-11)",
        fontFamily: "var(--pnv-font-mono)",
        whiteSpace: "nowrap",
        pointerEvents: "none",
        zIndex: Z_MENU,
        boxShadow: "var(--pnv-shadow-tooltip)",
        lineHeight: 1.5,
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
