/**
 * How closely a drawn graph agrees with show_graph's picture of it (#34).
 *
 * Compares where PsyNeuView drew each node with where show_graph (Graphviz,
 * on show_graph's own description) puts the node of the same name. Only
 * relations are compared — which node is above, below or level with which,
 * and which is left of which in a row — so the two pictures' different sizes
 * and scales don't matter.
 *
 * Both inputs are node centers with y growing downward, in any units.
 */

export interface Center {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Agreement {
  /** Nodes drawn on the canvas. */
  nodes: number;
  /** Of those, how many show_graph also draws. */
  matched: number;
  /** Canvas nodes show_graph doesn't draw. */
  unmatched: string[];
  /** Pairs of matched nodes whose vertical relation (above, level, below) agrees. */
  rows: { agree: number; pairs: number };
  /** Pairs on one show_graph row whose left/right order agrees. */
  order: { agree: number; pairs: number };
  /** Pairs of canvas boxes that overlap. */
  overlaps: [string, string][];
}

// show_graph's ranks share a y exactly; PsyNeuView centers come from them by
// one scale, plus rounding to whole pixels.
const LEVEL_REF = 0.5;
const LEVEL_DRAWN = 2;

const relation = (a: number, b: number, tol: number) => (Math.abs(a - b) <= tol ? 0 : Math.sign(b - a));

/**
 * Compare `drawn` (canvas boxes, top-left + size) with `reference`
 * (show_graph's node centers), by name.
 */
export function measureAgreement(drawn: Map<string, Box>, reference: Map<string, Center>): Agreement {
  const names = [...drawn.keys()];
  const matched = names.filter((n) => reference.has(n));
  const center = (b: Box): Center => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

  const rows = { agree: 0, pairs: 0 };
  const order = { agree: 0, pairs: 0 };
  for (let i = 0; i < matched.length; i++) {
    for (let j = i + 1; j < matched.length; j++) {
      const [ra, rb] = [reference.get(matched[i])!, reference.get(matched[j])!];
      const [da, db] = [center(drawn.get(matched[i])!), center(drawn.get(matched[j])!)];
      const vRef = relation(ra.y, rb.y, LEVEL_REF);
      rows.pairs++;
      if (vRef === relation(da.y, db.y, LEVEL_DRAWN)) rows.agree++;
      if (vRef === 0) {
        order.pairs++;
        if (relation(ra.x, rb.x, LEVEL_REF) === relation(da.x, db.x, LEVEL_DRAWN)) order.agree++;
      }
    }
  }

  const overlaps: [string, string][] = [];
  const boxes = [...drawn.entries()];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const [a, b] = [boxes[i][1], boxes[j][1]];
      // A pixel of slack: boxes drawn edge to edge don't overlap.
      if (a.x + a.w > b.x + 1 && b.x + b.w > a.x + 1 && a.y + a.h > b.y + 1 && b.y + b.h > a.y + 1) {
        overlaps.push([boxes[i][0], boxes[j][0]]);
      }
    }
  }

  return {
    nodes: names.length,
    matched: matched.length,
    unmatched: names.filter((n) => !reference.has(n)),
    rows,
    order,
    overlaps,
  };
}

/** A fraction as a share, 1 when there was nothing to compare. */
export const share = ({ agree, pairs }: { agree: number; pairs: number }) => (pairs === 0 ? 1 : agree / pairs);

/** A node's shape and drawn size: its shape kind (NodeShape) and its box. */
export interface ShapedBox {
  shape: string;
  w: number;
  h: number;
}

/** A node whose shape isn't show_graph's: what show_graph draws, and what the canvas does. */
export interface ShapeMismatch {
  node: string;
  /** show_graph's Graphviz shape, the canvas kind that stands for it, and width over height. */
  expected: { shape: string; kind: string | null; aspect: number };
  actual: { shape: string; aspect: number };
}

/** How far a node's proportions may stray from show_graph's (#385). */
export const ASPECT_TOLERANCE = 0.05;

/**
 * Does each node have show_graph's shape (#385)? For every canvas node show_graph
 * also draws, its shape kind must be the kind show_graph's Graphviz `shape`
 * names (`kindOf` maps one to the other), and its width-to-height ratio
 * within ASPECT_TOLERANCE of show_graph's. Sizes differ (PsyNeuView's text
 * is bigger), proportions shouldn't. `reference` sizes are show_graph's, in
 * any unit; `drawn` sizes are the canvas's.
 */
export function measureShapes(
  drawn: Map<string, ShapedBox>,
  reference: Map<string, { shape?: string; w: number; h: number }>,
  kindOf: (graphvizShape: string) => string | null,
): { agree: number; nodes: number; off: string[]; mismatches: ShapeMismatch[] } {
  let agree = 0;
  let nodes = 0;
  const off: string[] = [];
  const mismatches: ShapeMismatch[] = [];
  for (const [name, d] of drawn) {
    const r = reference.get(name);
    if (!r || !r.shape || !(r.h > 0) || !(d.h > 0)) continue;
    nodes++;
    const want = kindOf(r.shape);
    const ratio = d.w / d.h / (r.w / r.h);
    const problems: string[] = [];
    if (want !== d.shape) problems.push(`${d.shape}, show_graph ${r.shape}`);
    if (Math.abs(ratio - 1) > ASPECT_TOLERANCE) {
      problems.push(`aspect ${(d.w / d.h).toFixed(2)}, show_graph ${(r.w / r.h).toFixed(2)}`);
    }
    if (problems.length) {
      off.push(`${name}: ${problems.join("; ")}`);
      mismatches.push({
        node: name,
        expected: { shape: r.shape, kind: want, aspect: r.w / r.h },
        actual: { shape: d.shape, aspect: d.w / d.h },
      });
    } else agree++;
  }
  return { agree, nodes, off, mismatches };
}

/** A node's self-loop as drawn: the node's box, and points along the loop, in any one unit. */
export interface DrawnLoop {
  box: Box;
  points: Center[];
}

/** Where a self-loop sits on its node, and how far it reaches out from the node's oval, as a share of the node's half-width. */
export interface LoopLook {
  side: string;
  reach: number;
}

const LOOP_SIDES = ["right", "below right", "below", "below left", "left", "above left", "above", "above right"];

/** The side and reach of a self-loop: its farthest point from the node's outline. */
export function loopLook({ box, points }: DrawnLoop): LoopLook {
  const a = box.w / 2, b = box.h / 2;
  let reach = 0, at = { x: 1, y: 0 };
  for (const p of points) {
    const d = { x: p.x - box.x - a, y: p.y - box.y - b };
    const onOval = Math.hypot(d.x / a, d.y / b); // 1 on the outline
    const out = onOval > 0 ? Math.hypot(d.x, d.y) * (1 - 1 / onOval) : 0;
    if (out > reach) {
      reach = out;
      at = d;
    }
  }
  const eighth = Math.round(Math.atan2(at.y / b, at.x / a) / (Math.PI / 4));
  return { side: LOOP_SIDES[(eighth + 8) % 8], reach: reach / Math.min(a, b) };
}

/**
 * How much larger or smaller than show_graph's a loop may be, as a ratio of
 * their reaches: PsyNeuView's nodes are enlarged by a little more or less
 * than the picture, and a loop may be drawn a step smaller to fit.
 */
export const LOOP_SIZE_TOLERANCE = 1.4;

/**
 * Is each self-loop on show_graph's side of its node, and about its size
 * (#771)? `drawn` is the canvas's loops and `reference` show_graph's, by node.
 * Loops on only one of the two pictures aren't counted here.
 */
export function measureSelfLoops(
  drawn: Map<string, DrawnLoop>,
  reference: Map<string, DrawnLoop>,
): { loops: number; side: number; size: number; offSide: string[]; offSize: string[] } {
  const out = { loops: 0, side: 0, size: 0, offSide: [] as string[], offSize: [] as string[] };
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  for (const [node, d] of drawn) {
    const r = reference.get(node);
    if (!r) continue;
    out.loops++;
    const [mine, theirs] = [loopLook(d), loopLook(r)];
    if (mine.side === theirs.side) out.side++;
    else out.offSide.push(`${node}: ${mine.side}, show_graph ${theirs.side}`);
    const ratio = mine.reach / theirs.reach;
    if (ratio <= LOOP_SIZE_TOLERANCE && ratio >= 1 / LOOP_SIZE_TOLERANCE) out.size++;
    else out.offSize.push(`${node}: reaches ${pct(mine.reach)} of the radius, show_graph ${pct(theirs.reach)}`);
  }
  return out;
}

/** One cubic Bézier piece of a line: its start, two control points and end. */
export type LinePiece = [Center, Center, Center, Center];

/** How a drawn line compares with show_graph's course for it (#771). */
export interface CourseLook {
  /** The farthest the line gets from show_graph's course, in the line's units. */
  stray: number;
  /** Its sharpest corner, in degrees: the turn where one piece meets the next. */
  corner: number;
  /** How many curve pieces it is drawn in. */
  pieces: number;
}

const apart = (a: Center, b: Center) => Math.hypot(b.x - a.x, b.y - a.y);

function pieceAt([p0, p1, p2, p3]: LinePiece, t: number): Center {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return { x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y };
}

/** The way a piece heads as it starts: towards its first control point that isn't on its start. */
function heading(points: Center[]): Center | null {
  const [from, ...rest] = points;
  const to = rest.find((p) => apart(from, p) > 0.01);
  if (!to) return null;
  const l = apart(from, to);
  return { x: (to.x - from.x) / l, y: (to.y - from.y) / l };
}

/** The sharpest corner of a line drawn in cubic pieces, in degrees: 0 when every piece carries on the way the last one ended. */
export function sharpestCorner(pieces: LinePiece[]): number {
  let worst = 0;
  let into: Center | null = null;
  for (const c of pieces) {
    const out = heading(c);
    if (!out) continue; // a piece of no length turns nothing
    if (into) worst = Math.max(worst, Math.acos(Math.max(-1, Math.min(1, into.x * out.x + into.y * out.y))));
    const back = heading([...c].reverse())!;
    into = { x: -back.x, y: -back.y };
  }
  return (worst * 180) / Math.PI;
}

/** The distance from `p` to the segment from `a` to `b`. */
function toSegment(p: Center, a: Center, b: Center): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

const SAMPLE_STEP = 3;
const samplesOf = (pieces: LinePiece[]): Center[] =>
  pieces.flatMap((c, i) => {
    const n = Math.max(4, Math.ceil((apart(c[0], c[1]) + apart(c[1], c[2]) + apart(c[2], c[3])) / SAMPLE_STEP));
    return Array.from({ length: n + (i ? 0 : 1) }, (_, k) => pieceAt(c, (k + (i ? 1 : 0)) / n));
  });

// How far show_graph's course is carried straight on past its ends, for a node
// drawn smaller than the picture is enlarged: more than any such gap.
const CARRY_ON = 60;

/**
 * Compare a line as drawn with show_graph's course for it (#771), both as
 * cubic pieces in the same units: `course` is show_graph's, put on the
 * canvas's scale. The line may carry the course straight on past either end,
 * to a node that stands a little further off than show_graph's: that isn't
 * straying.
 */
export function measureCourse(drawn: LinePiece[], course: LinePiece[]): CourseLook {
  const ref = samplesOf(course);
  const first = heading(course[0]);
  const last = heading([...course[course.length - 1]].reverse());
  if (first) ref.unshift({ x: ref[0].x - first.x * CARRY_ON, y: ref[0].y - first.y * CARRY_ON });
  if (last) {
    const end = ref[ref.length - 1];
    ref.push({ x: end.x - last.x * CARRY_ON, y: end.y - last.y * CARRY_ON });
  }
  let stray = 0;
  for (const p of samplesOf(drawn)) {
    let least = Infinity;
    for (let k = 1; k < ref.length; k++) least = Math.min(least, toSegment(p, ref[k - 1], ref[k]));
    stray = Math.max(stray, least);
  }
  return { stray, corner: sharpestCorner(drawn), pieces: drawn.length };
}

/** A line on show_graph's course as the canvas draws it: the nodes it joins, and its pieces. */
export interface DrawnCourse {
  ends: string;
  pieces: LinePiece[];
  /** Drawn straight through its two nodes' centres on purpose (#694; utils/straightenCourses.ts). */
  straightened?: boolean;
}

/**
 * The farthest a line may stray from show_graph's course, in canvas units:
 * the most the app ever nudges one (MAX_NUDGE, 12), and a unit for reading it
 * off the screen.
 */
export const COURSE_STRAY = 13;
/**
 * The same for a line straightened on purpose (#694): show_graph draws it in
 * the left of three lanes, a sixth of the node's width off its middle.
 */
export const STRAIGHTENED_STRAY = 20;
/** The sharpest corner a line may have, in degrees. show_graph's own turn by up to 5 where the arrowhead starts. */
export const COURSE_CORNER = 8;
/** How many more curve pieces than show_graph's a line may be drawn in: one where a bow peaks, and one each side. */
export const COURSE_EXTRA_PIECES = 3;

/**
 * How closely the canvas draws show_graph's courses (#771): the farthest any
 * line strays, its sharpest corner and the most pieces, and by name each line
 * past the limits above. `drawn` is in canvas units with `boxes`, the nodes'
 * boxes there; `reference` is show_graph's, with its node `centers`, in its
 * own units: the picture is put on the canvas's scale by the nodes both draw.
 * Lines between the same two nodes are matched to the course each is nearest.
 */
export function measureCourses(
  drawn: DrawnCourse[],
  boxes: Map<string, Box>,
  reference: { ends: string; pieces: LinePiece[] }[],
  centers: Map<string, Center>,
): CourseLook & { lines: number; off: string[] } {
  const out = { lines: 0, stray: 0, corner: 0, pieces: 0, off: [] as string[] };
  const both = [...boxes].flatMap(([id, b]) => {
    const r = centers.get(id);
    return r ? [{ r, c: { x: b.x + b.w / 2, y: b.y + b.h / 2 } }] : [];
  });
  if (both.length < 2) return out;
  // One scale and a shift, as the canvas enlarges the picture: least squares.
  const mean = (of: (p: (typeof both)[number]) => number) => both.reduce((s, p) => s + of(p), 0) / both.length;
  const [rx, ry, cx, cy] = [mean((p) => p.r.x), mean((p) => p.r.y), mean((p) => p.c.x), mean((p) => p.c.y)];
  let over = 0, under = 0;
  for (const { r, c } of both) {
    over += (r.x - rx) * (c.x - cx) + (r.y - ry) * (c.y - cy);
    under += (r.x - rx) ** 2 + (r.y - ry) ** 2;
  }
  const scale = under ? over / under : 1;
  const onCanvas = (p: Center): Center => ({ x: cx + (p.x - rx) * scale, y: cy + (p.y - ry) * scale });
  const waiting = reference.map((r) => ({ ends: r.ends, own: r.pieces.length, pieces: r.pieces.map((c) => c.map(onCanvas) as LinePiece) }));
  for (const line of drawn) {
    let best: { at: number; look: CourseLook } | null = null;
    waiting.forEach((r, at) => {
      if (r.ends !== line.ends) return;
      const look = measureCourse(line.pieces, r.pieces);
      if (!best || look.stray < best.look.stray) best = { at, look };
    });
    if (!best) continue;
    const { at, look } = best as { at: number; look: CourseLook };
    const [{ own }] = waiting.splice(at, 1);
    out.lines++;
    out.stray = Math.max(out.stray, look.stray);
    out.corner = Math.max(out.corner, look.corner);
    out.pieces = Math.max(out.pieces, look.pieces);
    const wrong: string[] = [];
    if (look.stray > (line.straightened ? STRAIGHTENED_STRAY : COURSE_STRAY)) wrong.push(`${look.stray.toFixed(1)} units off show_graph's course`);
    if (look.corner > COURSE_CORNER) wrong.push(`a corner of ${Math.round(look.corner)} degrees`);
    if (look.pieces > own + COURSE_EXTRA_PIECES) wrong.push(`${look.pieces} pieces, show_graph ${own}`);
    if (wrong.length) out.off.push(`${line.ends.replace("\u0000", " → ")}: ${wrong.join(", ")}`);
  }
  return out;
}
