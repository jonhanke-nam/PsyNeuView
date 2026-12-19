/**
 * Keep a context menu inside the window (#109), the way macOS does: a menu
 * opened near the bottom edge opens upward from the pointer, and near the
 * right edge it opens to the left of it. Without this a node's menu opened
 * on a node near the bottom of the canvas (the input row, where inputs sit
 * by convention) ran off the window, its items out of reach.
 *
 * `x`, `y` are the pointer's window coordinates; the result is where the
 * menu's top-left corner goes. Measured before paint, so the menu never
 * flashes in the wrong place.
 */
import { useLayoutEffect, useState, type RefObject } from "react";

/** A menu keeps this far from the window's edge. */
const EDGE = 4;

/** Where a menu of size `w`×`h`, opened at the pointer (x, y), fits. */
export function placeInWindow(x: number, y: number, w: number, h: number, winW: number, winH: number) {
  let left = x;
  let top = y;
  if (left + w > winW - EDGE) left = Math.max(EDGE, x - w);
  if (top + h > winH - EDGE) top = Math.max(EDGE, Math.min(y - h, winH - EDGE - h));
  return { left, top };
}

export function useMenuInWindow(ref: RefObject<HTMLElement | null>, x: number, y: number) {
  const [pos, setPos] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const r = el.getBoundingClientRect();
      const next = placeInWindow(x, y, r.width, r.height, window.innerWidth, window.innerHeight);
      setPos((p) => (p.left === next.left && p.top === next.top ? p : next));
    };
    place();
    // The menu can change size while open (Rename… turns a row into a field).
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [ref, x, y]);
  return pos;
}

/** An anchor's box in window coordinates (a DOMRect will do). */
export interface AnchorBox {
  left: number;
  top: number;
  bottom: number;
}

/**
 * Where a `w`×`h` drop-down menu under its button goes (#606 B9): below the
 * button, its left edge on the button's, moved left as far as it must to stay
 * inside the window. With no room below it opens above the button, and with
 * no room there either it sits as low as the window allows.
 */
export function placeDropdown(anchor: AnchorBox, w: number, h: number, winW: number, winH: number) {
  const GAP = 2;
  const left = Math.max(EDGE, Math.min(anchor.left, winW - EDGE - w));
  let top = anchor.bottom + GAP;
  if (top + h > winH - EDGE) {
    const above = anchor.top - GAP - h;
    top = above >= EDGE ? above : Math.max(EDGE, winH - EDGE - h);
  }
  return { left, top };
}

/**
 * Keep a button's drop-down menu inside the window rather than inside its
 * pane (#606 B9). The menu is drawn in document.body with `position: fixed`
 * at the returned place (null until measured: keep it hidden until then), so
 * a narrow pane's edge no longer cuts it off. Measured before paint, and again
 * when the window or the menu changes size.
 */
export function useDropdownInWindow(
  open: boolean,
  anchorRef: RefObject<HTMLElement | null>,
  menuRef: RefObject<HTMLElement | null>,
) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const place = () => {
      const a = anchorRef.current;
      const m = menuRef.current;
      if (!a || !m) return;
      const r = m.getBoundingClientRect();
      const next = placeDropdown(a.getBoundingClientRect(), r.width, r.height, window.innerWidth, window.innerHeight);
      setPos((p) => (p && p.left === next.left && p.top === next.top ? p : next));
    };
    place();
    window.addEventListener("resize", place);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    if (menuRef.current) ro?.observe(menuRef.current);
    if (anchorRef.current) ro?.observe(anchorRef.current);
    return () => {
      window.removeEventListener("resize", place);
      ro?.disconnect();
    };
  }, [open, anchorRef, menuRef]);
  return pos;
}
