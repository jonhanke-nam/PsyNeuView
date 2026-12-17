/**
 * Where something can lie over the graph without hiding any of it (#770): the
 * banner that asks for a click, and the form a condition opens. Nothing on the
 * graph may be hidden, least of all while someone is asked to click a node.
 */
export interface Box { x0: number; y0: number; x1: number; y1: number }

export interface Drawn {
  /** Nodes, clocks, names and the canvas's own buttons: never covered. */
  solid: Box[];
  /** Points along the lines: kept clear too, where there is room. */
  lines: { x: number; y: number }[];
}

/** From the canvas's edge, and from what is drawn. */
const EDGE = 12;
const GAP = 6;
const STEP = 16;

const meets = (a: Box, b: Box) => a.x0 < b.x1 + GAP && a.x1 > b.x0 - GAP && a.y0 < b.y1 + GAP && a.y1 > b.y0 - GAP;
const holds = (a: Box, p: { x: number; y: number }) => p.x > a.x0 - GAP && p.x < a.x1 + GAP && p.y > a.y0 - GAP && p.y < a.y1 + GAP;

/** Whether a box lies clear of everything but the lines. */
export const isClear = (box: Box, drawn: Drawn) => !drawn.solid.some((s) => meets(box, s));

/** Along the canvas's edges: the top from its middle outwards, then the bottom, then down each side. */
function* along(width: number, height: number, w: number, h: number): Generator<[number, number]> {
  const right = width - EDGE - w;
  const bottom = height - EDGE - h;
  if (right < EDGE || bottom < EDGE) return;
  const middle = (width - w) / 2;
  for (const y of [EDGE, bottom]) {
    for (let d = 0; middle - d >= EDGE - STEP; d += STEP) {
      yield [Math.max(EDGE, middle - d), y];
      yield [Math.min(right, middle + d), y];
    }
  }
  for (let y = EDGE; y <= bottom; y += STEP) {
    yield [right, y];
    yield [EDGE, y];
  }
}

/** The first place along the edges that hides nothing, not even part of a line. `overLines`: lines don't count. */
export function clearPlace(width: number, height: number, w: number, h: number, drawn: Drawn, overLines = false): { x: number; y: number } | null {
  for (const [x, y] of along(width, height, w, h)) {
    const box = { x0: x, y0: y, x1: x + w, y1: y + h };
    if (isClear(box, drawn) && (overLines || !drawn.lines.some((p) => holds(box, p)))) return { x, y };
  }
  return null;
}

const SOLID = [
  ".react-flow__node:not(.react-flow__node-compositionNode)", ".react-flow__edgelabel-renderer > *",
  "[data-testid='schedule-mark']", "[data-testid='composition-frame-name']", ".react-flow__panel",
].join(", ");

/** What is drawn in `pane` (the canvas) now, measured from its corner. `lines`: the slower part. */
export function readDrawn(pane: HTMLElement, not: Element | null, lines = true): Drawn {
  const from = pane.getBoundingClientRect();
  const solid: Box[] = [];
  const add = (el: Element) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.width * r.height > (from.width * from.height) / 2) return;
    solid.push({ x0: r.left - from.left, y0: r.top - from.top, x1: r.right - from.left, y1: r.bottom - from.top });
  };
  pane.querySelectorAll(SOLID).forEach(add);
  // The canvas's own buttons and panels; what only follows the pointer isn't one.
  for (const el of pane.children) {
    if (el !== not && !el.classList.contains("react-flow") && getComputedStyle(el).pointerEvents !== "none") add(el);
  }
  const points: Drawn["lines"] = [];
  if (lines) {
    for (const path of pane.querySelectorAll<SVGPathElement>(".react-flow__edge-path")) {
      const m = path.getScreenCTM();
      const length = m ? path.getTotalLength() : 0;
      if (!m || !length) continue;
      const n = Math.min(60, Math.ceil((length * m.a) / STEP));
      for (let i = 0; i <= n; i++) {
        const p = path.getPointAtLength((length * i) / n);
        points.push({ x: p.x * m.a + p.y * m.c + m.e - from.left, y: p.x * m.b + p.y * m.d + m.f - from.top });
      }
    }
  }
  return { solid, lines: points };
}
