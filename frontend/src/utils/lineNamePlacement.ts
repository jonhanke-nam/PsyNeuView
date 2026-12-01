/**
 * Where each line's name goes, so no two names overlap and no name covers a
 * node (#508; design principle 3, nothing hidden on the graph, #389).
 *
 * Each name stays on its own line. For each line, in turn:
 *   1. slide the name along the line, from the middle outwards, to the first
 *      free spot between 0.2 and 0.8 of its length;
 *   2. failing that, set it just beside the line, on either side;
 *   3. failing that, make room by moving one name already placed, if that
 *      name then finds a free spot of its own;
 *   4. failing that, shorten it (the full name shows on hover), and try
 *      again;
 *   5. failing that (a line too short for any name, between two nodes closer
 *      than a name is tall, #513), move it further off to one side of the
 *      line, out past the nodes, to the nearest free spot;
 *   6. if even that finds nothing, it goes where it covers least.
 * Short lines go first, as they have the least room. The result depends only
 * on the lines, the names and the nodes, so the same layout always puts the
 * names in the same places. It runs once per layout, not during a drag
 * (components/graph/LineNamePlacer.tsx); during a drag each name keeps its
 * place on its line and moves with it.
 *
 * All lengths are flow units.
 */

export type P = { x: number; y: number };
export interface Box { x0: number; y0: number; x1: number; y1: number }

/** A name's place on its line: a fraction of its length, and a sideways shift. */
export interface LineNamePlace {
  /** Fraction along the line's length, from its start. */
  t: number;
  /** Sideways shift, along the line's left-hand normal (flow units). */
  off: number;
  /** The shortened name, when the full one didn't fit (the full one is the tooltip). */
  short?: string;
}

export interface LineToName {
  id: string;
  /** The line as drawn, sampled along its length. */
  pts: P[];
  text: string;
  /** The font the name is drawn in, when not the line-name badge's (a scheduling condition's badge). */
  font?: string;
}

/** The User Timing measure each placement records, for the e2e checks. */
export const LINE_NAMES_MEASURE = "pnv-place-line-names";

/** The span of a line a name may sit on. */
export const T_MIN = 0.2;
export const T_MAX = 0.8;
const T_STEP = 0.05;
/** The room left round a name, so two names side by side still read apart. */
export const NAME_GAP = 2;
/** The fewest characters a shortened name keeps, before its "…". */
const MIN_CHARS = 4;
/** How far, at most, a name sits off its line beyond touching it. */
const BESIDE_GAP = 2;
/** Step 5: how far further off a name may go, and in what steps. */
const FAR_MAX = 600;
const FAR_STEP = 6;

// The label badge (ProjectionEdge.tsx): 10px monospace, 2px 6px padding, a
// 1px border, 14px line height.
export const NAME_FONT = "10px monospace";
export const NAME_PAD_X = 6 + 1;
export const NAME_HEIGHT = 14 + 2 * 2 + 2 * 1;
const FALLBACK_CHAR = 6.02;

let measureCtx: CanvasRenderingContext2D | null | undefined;
const WIDTHS = new Map<string, number>();
/** A name's width as the badge draws it (the text measured, plus padding and border). */
export function nameWidth(text: string, font = NAME_FONT): number {
  const key = font + "\u0000" + text;
  let w = WIDTHS.get(key);
  if (w === undefined) {
    if (WIDTHS.size > 4000) WIDTHS.clear();
    w = measureName(text, font);
    WIDTHS.set(key, w);
  }
  return w;
}
function measureName(text: string, font: string): number {
  if (measureCtx === undefined) {
    try {
      measureCtx = typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;
    } catch {
      measureCtx = null;
    }
  }
  if (measureCtx) measureCtx.font = font;
  const px = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 10);
  const w = measureCtx ? measureCtx.measureText(text).width : (text.length * FALLBACK_CHAR * px) / 10;
  return Math.ceil(w) + 2 * NAME_PAD_X;
}

/** A line's cumulative length at each sample. */
export function lengths(pts: P[]): number[] {
  const out = [0];
  for (let i = 1; i < pts.length; i++) out.push(out[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  return out;
}

/**
 * The point `t` of the way along the line, shifted `off` along its left-hand
 * normal (the direction it runs, turned a quarter to the left on screen).
 * `cum` is `lengths(pts)`, passed in when it is already known.
 */
export function pointOnLine(pts: P[], t: number, off = 0, cum = lengths(pts)): P {
  if (!pts.length) return { x: 0, y: 0 };
  if (pts.length === 1) return pts[0];
  const total = cum[cum.length - 1];
  const want = Math.max(0, Math.min(total, total * t));
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= want) lo = mid;
    else hi = mid;
  }
  const a = pts[lo], b = pts[hi];
  const seg = cum[hi] - cum[lo];
  const f = seg > 0 ? (want - cum[lo]) / seg : 0;
  const x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f;
  if (!off) return { x, y };
  const [nx, ny] = normalAt(pts, cum, want);
  return { x: x + nx * off, y: y + ny * off };
}

/** The line's left-hand unit normal at a length, from its run over a short window. */
function normalAt(pts: P[], cum: number[], at: number): [number, number] {
  const total = cum[cum.length - 1];
  const span = Math.min(12, total / 4);
  const p = pointOnLine(pts, total ? Math.max(0, at - span) / total : 0, 0, cum);
  const q = pointOnLine(pts, total ? Math.min(total, at + span) / total : 1, 0, cum);
  const dx = q.x - p.x, dy = q.y - p.y;
  const L = Math.hypot(dx, dy) || 1;
  return [dy / L, -dx / L];
}

const boxAt = (c: P, w: number, h: number): Box => ({ x0: c.x - w / 2, y0: c.y - h / 2, x1: c.x + w / 2, y1: c.y + h / 2 });

/** How much two boxes overlap (area), 0 when they are apart. */
export function overlapArea(a: Box, b: Box): number {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return w > 0 && h > 0 ? w * h : 0;
}

/** The candidate fractions along a line, from the middle outwards. */
function candidateTs(): number[] {
  const out = [0.5];
  for (let k = 1; 0.5 + k * T_STEP <= T_MAX + 1e-9; k++) out.push(0.5 - k * T_STEP, 0.5 + k * T_STEP);
  return out.map((t) => Math.round(t * 1000) / 1000);
}
const TS = candidateTs();

/** The shortened forms of a name, longest first. */
function shortenings(text: string): string[] {
  const out: string[] = [];
  for (const f of [0.75, 0.5, 0.33]) {
    const n = Math.max(MIN_CHARS, Math.floor(text.length * f));
    if (n < text.length - 1) out.push(text.slice(0, n) + "…");
  }
  const min = text.slice(0, MIN_CHARS) + "…";
  if (text.length > MIN_CHARS + 1 && !out.includes(min)) out.push(min);
  return out;
}

type Prepared = LineToName & { cum: number[]; total: number };
type Spot = { t: number; off: number; box: Box };

/**
 * Place every line's name. `nodes` are the boxes no name may cover
 * (composition frames left out: names sit inside them on purpose).
 */
export function placeLineNames(lines: LineToName[], nodes: Box[], gap = NAME_GAP): Record<string, LineNamePlace> {
  const prepared: Prepared[] = lines
    .filter((l) => l.pts.length >= 2 && l.text)
    .map((l) => {
      const cum = lengths(l.pts);
      return { ...l, cum, total: cum[cum.length - 1] };
    })
    // Shortest first (the least room), then by id, so the order never depends
    // on the order the lines were drawn in.
    .sort((a, b) => a.total - b.total || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const padded = nodes.map((n) => ({ x0: n.x0 - gap, y0: n.y0 - gap, x1: n.x1 + gap, y1: n.y1 + gap }));
  // The names placed so far, by line id (insertion order is placement order).
  const placed = new Map<string, { spot: Spot; short?: string }>();
  const h = NAME_HEIGHT + gap;
  const free = (b: Box) => {
    for (const n of padded) if (overlapArea(b, n) > 0) return false;
    for (const o of placed.values()) if (overlapArea(b, o.spot.box) > 0) return false;
    return true;
  };
  // Covered area, a node's counting double: for the last resort.
  const cover = (b: Box) => {
    let a = 0;
    for (const n of padded) a += 2 * overlapArea(b, n);
    for (const o of placed.values()) a += overlapArea(b, o.spot.box);
    return a;
  };
  const widthOf = (text: string, l: LineToName) => nameWidth(text, l.font) + gap;

  // The spots for a name of width w: on the line, then just beside it.
  const spots = function* (l: Prepared, w: number): Generator<Spot> {
    for (const t of TS) yield { t, off: 0, box: boxAt(pointOnLine(l.pts, t, 0, l.cum), w, h) };
    for (const t of TS) {
      const [nx, ny] = normalAt(l.pts, l.cum, l.total * t);
      // Just clear of the line: the box's half-extent across it, plus a little.
      const off = (Math.abs(nx) * w) / 2 + (Math.abs(ny) * h) / 2 + BESIDE_GAP;
      for (const s of [1, -1]) yield { t, off: s * off, box: boxAt(pointOnLine(l.pts, t, s * off, l.cum), w, h) };
    }
  };
  const firstFree = (l: Prepared, w: number): Spot | null => {
    for (const spot of spots(l, w)) if (free(spot.box)) return spot;
    return null;
  };
  // Failing a free spot, make room: take a spot where only one name already
  // placed is in the way (no node), if that name then finds a free spot of
  // its own, the nearer to its line's middle the better.
  const withRoom = (l: Prepared, w: number): Spot | null => {
    for (const mine of spots(l, w)) {
      let nodeHit = false;
      for (const n of padded) if (overlapArea(mine.box, n) > 0) { nodeHit = true; break; }
      if (nodeHit) continue;
      const inWay: string[] = [];
      for (const [id, o] of placed) if (overlapArea(mine.box, o.spot.box) > 0) inWay.push(id);
      if (inWay.length !== 1) continue;
      const id = inWay[0];
      const was = placed.get(id)!;
      const other = byId.get(id)!;
      placed.delete(id);
      placed.set(l.id, { spot: mine });
      const theirs = firstFree(other, widthOf(was.short ?? other.text, other));
      placed.delete(l.id);
      placed.set(id, theirs ? { spot: theirs, short: was.short } : was);
      if (theirs) return mine;
    }
    return null;
  };
  // Step 5: further off to one side, the nearest free spot first.
  const farOff = (l: Prepared, w: number): Spot | null => {
    for (let extra = FAR_STEP; extra <= FAR_MAX; extra += FAR_STEP) {
      for (const t of TS) {
        const [nx, ny] = normalAt(l.pts, l.cum, l.total * t);
        const off = (Math.abs(nx) * w) / 2 + (Math.abs(ny) * h) / 2 + BESIDE_GAP + extra;
        for (const s of [1, -1]) {
          const box = boxAt(pointOnLine(l.pts, t, s * off, l.cum), w, h);
          if (free(box)) return { t, off: s * off, box };
        }
      }
    }
    return null;
  };
  const byId = new Map(prepared.map((l) => [l.id, l]));
  const fit = (l: Prepared, text: string) => {
    const w = widthOf(text, l);
    return firstFree(l, w) ?? withRoom(l, w);
  };

  for (const l of prepared) {
    let got = fit(l, l.text);
    let short: string | undefined;
    if (!got) {
      for (const s of shortenings(l.text)) {
        got = fit(l, s);
        if (got) { short = s; break; }
      }
    }
    if (!got) {
      got = farOff(l, widthOf(l.text, l));
      if (got) short = undefined;
    }
    if (!got) {
      // Nowhere free: the shortest form, where it covers least.
      short = shortenings(l.text).pop();
      const w = widthOf(short ?? l.text, l);
      let best: (Spot & { a: number }) | null = null;
      for (const spot of spots(l, w)) {
        const a = cover(spot.box);
        if (!best || a < best.a) best = { ...spot, a };
      }
      got = best!;
    }
    placed.set(l.id, { spot: got, short });
  }
  const out: Record<string, LineNamePlace> = {};
  for (const l of prepared) {
    const { spot, short } = placed.get(l.id)!;
    out[l.id] = short ? { t: spot.t, off: round(spot.off), short } : { t: spot.t, off: round(spot.off) };
  }
  return out;
}

const round = (v: number) => Math.round(v * 10) / 10;

/** Two placements the same (so an unchanged one keeps its identity, and its line doesn't redraw). */
export const samePlace = (a: LineNamePlace | undefined, b: LineNamePlace | undefined) =>
  !!a && !!b && a.t === b.t && a.off === b.off && a.short === b.short;
