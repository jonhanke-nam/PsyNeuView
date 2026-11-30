/**
 * A count of the user's moves on the canvas: a node dragged, an arrow
 * reshaped, the inputs and outputs tidied (#444).
 *
 * Switching Layout: Auto / Custom reloads the model to pick up the saved
 * layout, which takes from half a second to a few seconds. A node dragged
 * while that reload is out used to be put back when it landed, so the drag
 * was lost. The switch reads the count when it sends the reload and drops the
 * reply if the count has moved: what the user did since wins, and it has
 * been saved as the custom layout.
 *
 * show_graph's layout answer (#501) has the same race, and it is waited for
 * after the user picked Like show_graph, so it can't just be dropped: it is
 * held while a node is being dragged (`afterDrag`) and then laid out around
 * the nodes the user moved since it was asked for (`movedSince`).
 *
 * Plain module state, not store state: it changes on every pointer move
 * during a drag and nothing needs to re-render when it does.
 */

let moves = 0;

type Point = { x: number; y: number };

// Where each move put the nodes it moved, newest last; `null` when a move
// isn't one of nodes (an arrow reshaped). Runs of the same nodes (every
// pointer move of one drag) share one entry, which keeps the latest places.
const log: { at: number; placed: Map<string, Point> | null }[] = [];
const LOG_MAX = 200;
// The count before the oldest move still in the log.
let logFrom = 0;

const sameIds = (a: Map<string, Point>, b: Map<string, Point>) =>
  a.size === b.size && [...a.keys()].every((id) => b.has(id));

/**
 * The user moved something on the canvas: the nodes `placed` (with where they
 * are now), or something that isn't a node's place when none are given.
 */
export function noteLayoutMove(placed?: Iterable<{ id: string; position: Point }>): void {
  moves += 1;
  const map = placed ? new Map([...placed].map((n) => [n.id, { ...n.position }] as const)) : null;
  const last = log[log.length - 1];
  if (last && map && last.placed && sameIds(last.placed, map)) {
    last.at = moves;
    last.placed = map;
    return;
  }
  log.push({ at: moves, placed: map });
  if (log.length > LOG_MAX) logFrom = log.shift()!.at;
}

/** How many moves so far; compare two readings to see if any came between. */
export function layoutMoveCount(): number {
  return moves;
}

/**
 * What the user moved after the count read `count`: the nodes, each where it
 * was last put, and whether anything else moved too (an arrow reshaped, or
 * more moves than are kept), which a layout can't be fitted around. The model
 * store doesn't follow a drag, so the places come from here.
 */
export function movedSince(count: number): { placed: Map<string, Point>; other: boolean } {
  const placed = new Map<string, Point>();
  if (count >= moves) return { placed, other: false };
  let other = count < logFrom;
  for (const entry of log) {
    if (entry.at <= count) continue;
    if (entry.placed) entry.placed.forEach((p, id) => placed.set(id, p));
    else other = true;
  }
  return { placed, other };
}

let dragging = false;
let waiting: (() => void)[] = [];

/** A node drag began: work that would redraw the graph waits for its end. */
export function noteDragStart(): void {
  dragging = true;
}

/** The drag ended and its result is in the model store: run what waited. */
export function noteDragEnd(): void {
  dragging = false;
  const run = waiting;
  waiting = [];
  run.forEach((fn) => fn());
}

/**
 * Run `fn` now, or when the node drag in progress ends. Redrawing the graph
 * mid-drag rebuilds the nodes under the pointer and the drag is lost (#501).
 */
export function afterDrag(fn: () => void): void {
  if (dragging) waiting.push(fn);
  else fn();
}
