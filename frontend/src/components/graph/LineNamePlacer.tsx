/**
 * Places the line names so none overlaps another or covers a node (#508):
 * the projections' names and the scheduling conditions' badges alike.
 *
 * Runs once the lines have settled after a layout, a view change or the end
 * of a drag: not while the pointer is held, so a dragged node's lines carry
 * their names with them, each at its place on its own line, and the names
 * are placed afresh when the drag ends. Renders nothing.
 */
import { useEffect, useRef, useState } from "react";
import { useStore, useStoreApi } from "@xyflow/react";
import { useLineNames } from "@/stores/lineNamesStore";
import { pathPoints } from "@/utils/selfLoop";
import { LINE_NAMES_MEASURE, placeLineNames, type Box, type LineToName, type P } from "@/utils/lineNamePlacement";

/** How long the lines must stay still before the names are placed. */
const SETTLE_MS = 80;

// The points along each line, kept while its path is unchanged.
const POINTS = new Map<string, P[]>();
export function linePoints(d: string): P[] {
  let pts = POINTS.get(d);
  if (!pts) {
    if (POINTS.size > 4000) POINTS.clear();
    pts = pathPoints(d, 4);
    POINTS.set(d, pts);
  }
  return pts;
}

export function LineNamePlacer() {
  const lines = useLineNames((s) => s.lines);
  const setPlaces = useLineNames((s) => s.setPlaces);
  const nodes = useStore((s) => s.nodes);
  const rf = useStoreApi();
  const held = useRef(false);
  const [released, setReleased] = useState(0);

  useEffect(() => {
    const down = () => { held.current = true; };
    const up = () => {
      if (!held.current) return;
      held.current = false;
      setReleased((n) => n + 1);
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (held.current) return; // placed when the pointer is let go
      const start = performance.now();
      const boxes: Box[] = [];
      rf.getState().nodeLookup.forEach((n) => {
        if (n.hidden || n.type === "compositionNode") return;
        const pos = n.internals?.positionAbsolute ?? n.position;
        const w = n.measured?.width, h = n.measured?.height;
        if (!pos || !w || !h) return;
        boxes.push({ x0: pos.x, y0: pos.y, x1: pos.x + w, y1: pos.y + h });
      });
      // A scheduling condition's badge: bold, 10px at the text scale (GSCEdge).
      let badgeFont: string | undefined;
      const fontOf = (badge?: boolean) => {
        if (!badge) return undefined;
        if (!badgeFont) {
          const scale = Number(getComputedStyle(document.documentElement).getPropertyValue("--pnv-text-scale")) || 1;
          badgeFont = `600 ${10 * scale}px monospace`;
        }
        return badgeFont;
      };
      const named: LineToName[] = Object.entries(lines).map(([id, l]) => ({ id, pts: linePoints(l.d), text: l.text, font: fontOf(l.badge) }));
      setPlaces(placeLineNames(named, boxes));
      try {
        performance.measure(LINE_NAMES_MEASURE, { start, duration: performance.now() - start });
      } catch {
        // No User Timing here.
      }
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [lines, nodes, released, rf, setPlaces]);

  return null;
}
