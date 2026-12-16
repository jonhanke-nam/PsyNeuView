/**
 * The banner that says what to click, over the graph but never over any of it
 * (#770): along an edge of the canvas where it hides nothing, narrower if
 * that helps, and in a row of its own above the canvas when there is no such
 * place. It stays put while its place is clear, and moves when the graph has
 * moved under it.
 */
import { useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { clearPlace, isClear, readDrawn } from "@/utils/clearPlace";

const WIDTHS = [560, 380, 260];

interface Props extends ComponentProps<"div"> {
  color: string;
  /** The row above the canvas. */
  above: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}

type Place = { x: number; y: number; width: number } | "above" | null;

export function GraphBanner({ color, above, children, ...rest }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const at = useRef<HTMLSpanElement>(null); // stays in the canvas when the banner is above it
  const [place, setPlace] = useState<Place>(null);
  const now = useRef(place);
  now.current = place;

  // After every render, as its words change its size; and as the graph moves.
  useLayoutEffect(() => {
    const look = () => {
      const el = box.current;
      const pane = at.current?.parentElement;
      // Above, it stays there: going back and forth would move the graph each time.
      if (!el || !pane || now.current === "above") return;
      const { clientWidth, clientHeight } = pane;
      const { current } = now;
      if (current) {
        const r = { x0: current.x, y0: current.y, x1: current.x + el.offsetWidth, y1: current.y + el.offsetHeight };
        if (r.x1 <= clientWidth && r.y1 <= clientHeight && isClear(r, readDrawn(pane, el, false))) return;
      }
      const drawn = readDrawn(pane, el);
      const was = el.style.maxWidth;
      // Narrower before over a line; over a line before moving the graph down for a row.
      let found: Place = "above";
      for (const [width, overLines] of [...WIDTHS.map((w) => [w, false] as const), ...WIDTHS.map((w) => [w, true] as const)]) {
        el.style.maxWidth = `${width}px`;
        const p = clearPlace(clientWidth, clientHeight, el.offsetWidth, el.offsetHeight, drawn, overLines);
        if (p) {
          found = { ...p, width };
          break;
        }
      }
      el.style.maxWidth = was;
      now.current = found;
      setPlace(found);
    };
    look();
    let timer = 0;
    const later = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(look, 100);
    };
    const pane = at.current?.parentElement;
    const moved = new MutationObserver(later);
    const view = pane?.querySelector(".react-flow__viewport");
    if (view) moved.observe(view, { attributes: true, attributeFilter: ["style", "transform"], childList: true, subtree: true });
    const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(later);
    if (pane) resized?.observe(pane);
    return () => {
      window.clearTimeout(timer);
      moved.disconnect();
      resized?.disconnect();
    };
  });

  const outside = place === "above" && above.current;
  const banner = (
    <div
      ref={box}
      {...rest}
      data-place={outside ? "above" : "canvas"}
      style={{
        ...(outside
          ? { margin: "4px 12px" }
          : { position: "absolute", left: place && place !== "above" ? place.x : 12, top: place && place !== "above" ? place.y : 12, zIndex: 20, width: "max-content", maxWidth: place && place !== "above" ? place.width : WIDTHS[0] }),
        background: color, color: "var(--pnv-on-primary)", padding: "6px 14px", borderRadius: 6,
        fontSize: "var(--pnv-fs-13)", boxShadow: "var(--pnv-shadow-banner)",
        // #696: the bar's Done button takes clicks; the rest lets them through.
        pointerEvents: "none",
      }}
    >
      {children}
    </div>
  );
  return (
    <>
      <span ref={at} hidden />
      {outside ? createPortal(banner, above.current!) : banner}
    </>
  );
}
