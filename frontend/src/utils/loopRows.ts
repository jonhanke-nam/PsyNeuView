/**
 * Rows for the nodes of a loop (#860).
 *
 * PsyNeuLink marks every node of a model's final loop as an OUTPUT (roles
 * CYCLE, OUTPUT, TERMINAL), and show_graph puts every OUTPUT on its top row.
 * For a looping model such as Cohen & Huston's Stroop horse race that puts all
 * four loop nodes side by side, with long arrows looping over and under them.
 *
 * Here a loop's nodes are placed by the graph's own structure instead: each
 * goes as many rows above the inputs as the fewest arrows it takes to reach
 * it from them. In the horse race the hidden layers and TASK, fed straight
 * from the inputs, share a middle row, and RESPONSE, one arrow further on,
 * sits on top. The loop's furthest nodes stay with the outputs, on the top
 * row, so the convention (inputs on the bottom, outputs on top, #212) still
 * holds for every node that isn't in a loop.
 *
 * `loopLevels` is the rule; `releaseLoopOutputs` applies it to show_graph's
 * description, for the automatic layout Like show_graph, the default. Layered
 * doesn't use it yet: there a loop's nodes stay on the outputs' row.
 */

export interface LoopEdge {
  source: string;
  target: string;
}

/** The nodes in a loop with at least one other node (self-loops don't count). */
export function nodesInLoops(nodes: string[], edges: LoopEdge[]): Set<string> {
  const out = new Map<string, string[]>(nodes.map((n) => [n, []]));
  for (const e of edges) {
    if (e.source === e.target || !out.has(e.source) || !out.has(e.target)) continue;
    out.get(e.source)!.push(e.target);
  }
  // Tarjan's strongly connected components, iteratively.
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const looped = new Set<string>();
  let next = 0;
  for (const root of nodes) {
    if (index.has(root)) continue;
    const work: { id: string; i: number }[] = [{ id: root, i: 0 }];
    index.set(root, next);
    low.set(root, next++);
    stack.push(root);
    onStack.add(root);
    while (work.length) {
      const top = work[work.length - 1];
      const succ = out.get(top.id)!;
      if (top.i < succ.length) {
        const w = succ[top.i++];
        if (!index.has(w)) {
          index.set(w, next);
          low.set(w, next++);
          stack.push(w);
          onStack.add(w);
          work.push({ id: w, i: 0 });
        } else if (onStack.has(w)) {
          low.set(top.id, Math.min(low.get(top.id)!, index.get(w)!));
        }
        continue;
      }
      work.pop();
      if (work.length) {
        const parent = work[work.length - 1].id;
        low.set(parent, Math.min(low.get(parent)!, low.get(top.id)!));
      }
      if (low.get(top.id) === index.get(top.id)) {
        const component: string[] = [];
        let w: string;
        do {
          w = stack.pop()!;
          onStack.delete(w);
          component.push(w);
        } while (w !== top.id);
        if (component.length > 1) for (const c of component) looped.add(c);
      }
    }
  }
  return looped;
}

/**
 * For each node in a loop that the inputs reach: how many arrows it is from
 * the nearest input. Nodes not in a loop, and loop nodes no input reaches,
 * have no level.
 */
export function loopLevels(nodes: string[], inputs: string[], edges: LoopEdge[]): Map<string, number> {
  const looped = nodesInLoops(nodes, edges);
  const levels = new Map<string, number>();
  if (looped.size === 0) return levels;
  const out = new Map<string, string[]>();
  for (const e of edges) {
    if (e.source === e.target) continue;
    (out.get(e.source) ?? out.set(e.source, []).get(e.source)!).push(e.target);
  }
  const dist = new Map<string, number>(inputs.map((i) => [i, 0]));
  const queue = [...inputs];
  while (queue.length) {
    const id = queue.shift()!;
    for (const t of out.get(id) ?? []) {
      if (dist.has(t)) continue;
      dist.set(t, dist.get(id)! + 1);
      queue.push(t);
    }
  }
  for (const n of looped) if (dist.has(n)) levels.set(n, dist.get(n)!);
  return levels;
}

/**
 * Whether an arrow runs back down a loop (or across a row of it): from a
 * loop node to another no nearer the top. Such arrows don't rank the loop.
 */
export function runsBack(levels: Map<string, number>, e: LoopEdge): boolean {
  const s = levels.get(e.source);
  const t = levels.get(e.target);
  return e.source !== e.target && s !== undefined && t !== undefined && s >= t;
}

// --- show_graph's description -------------------------------------------------

/** A DOT id: quoted, a name, or a number. */
const ID = String.raw`"(?:[^"\\]|\\.)*"|[A-Za-z_\u0080-\uffff][\w\u0080-\uffff]*|-?(?:\.\d+|\d+(?:\.\d*)?)`;
const EDGE = new RegExp(String.raw`^(\s*)(${ID})((?::(?:${ID}))*)\s*->\s*(${ID})((?::(?:${ID}))*)\s*(\[.*\])?\s*;?\s*$`);
const LONE_ID = new RegExp(String.raw`^\s*(${ID})\s*;?\s*$`);
const OPEN = /^\s*(?:subgraph\b[^{]*)?\{\s*$/;
const RANK = /^\s*rank\s*=\s*"?(\w+)"?\s*;?\s*$/;
const CLOSE = /^\s*\}\s*$/;

const unquote = (id: string) => (id.startsWith('"') ? id.slice(1, -1).replace(/\\(.)/g, "$1") : id);
const quote = (name: string) => `"${name.replace(/(["\\])/g, "\\$1")}"`;

interface RankBlock {
  rank: string;
  /** The line of its closing brace. */
  end: number;
  /** Indentation of the block's own lines. */
  indent: string;
  members: { name: string; line: number }[];
}

/**
 * show_graph's description with the nodes of a loop placed by `loopLevels`:
 * out of the top row (`rank=sink`) and onto a row per level, those nearer the
 * inputs lower down, and with the arrows that run back down the loop left out
 * of the ranking (`constraint=false`; they are still drawn). The loop's
 * furthest nodes stay on the top row. A description with no such loop comes
 * back unchanged.
 */
export function releaseLoopOutputs(dot: string): string {
  const lines = dot.split("\n");
  const edges: (LoopEdge & { line: number })[] = [];
  const blocks: RankBlock[] = [];
  const names = new Set<string>();
  const open: (RankBlock | null)[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const edge = EDGE.exec(line);
    if (edge) {
      const [source, target] = [unquote(edge[2]), unquote(edge[4])];
      names.add(source).add(target);
      if (!/style\s*=\s*"?invis/.test(edge[6] ?? "")) edges.push({ source, target, line: i });
      continue;
    }
    if (OPEN.test(line)) {
      open.push(null);
      continue;
    }
    if (CLOSE.test(line)) {
      const block = open.pop();
      if (block) {
        block.end = i;
        blocks.push(block);
      }
      continue;
    }
    const rank = RANK.exec(line);
    if (rank && open.length && open[open.length - 1] === null) {
      open[open.length - 1] = { rank: rank[1], end: -1, indent: /^\s*/.exec(line)![0], members: [] };
      continue;
    }
    const lone = LONE_ID.exec(line);
    const block = open.length ? open[open.length - 1] : null;
    if (lone && block) block.members.push({ name: unquote(lone[1]), line: i });
  }

  const inputs = blocks.filter((b) => b.rank === "source").flatMap((b) => b.members.map((m) => m.name));
  for (const b of blocks) for (const m of b.members) names.add(m.name);
  const levels = loopLevels([...names], inputs, edges);
  if (levels.size === 0) return dot;

  // Per top-row block: the loop nodes below the loop's furthest ones.
  const lowered = new Map<RankBlock, Map<number, string[]>>();
  const drop = new Set<number>();
  for (const b of blocks) {
    if (b.rank !== "sink" && b.rank !== "max") continue;
    // A node that is an input too is left where it is, as ioRows.ts leaves it.
    const inLoop = b.members.filter((m) => levels.has(m.name) && !inputs.includes(m.name));
    if (inLoop.length === 0) continue;
    const top = Math.max(...inLoop.map((m) => levels.get(m.name)!));
    const rows = new Map<number, string[]>();
    for (const m of inLoop) {
      const level = levels.get(m.name)!;
      if (level >= top) continue;
      (rows.get(level) ?? rows.set(level, []).get(level)!).push(m.name);
      drop.add(m.line);
    }
    if (rows.size) lowered.set(b, rows);
  }
  if (lowered.size === 0) return dot;

  const back = new Set(edges.filter((e) => runsBack(levels, e)).map((e) => e.line));
  const after = new Map<number, string[]>();
  for (const [b, rows] of lowered) {
    const outer = b.indent.replace(/\t$|  $/, "");
    const added: string[] = [];
    for (const level of [...rows.keys()].sort((x, y) => x - y)) {
      added.push(`${outer}{`, `${b.indent}rank=same`, ...rows.get(level)!.map((n) => `${b.indent}${quote(n)}`), `${outer}}`);
    }
    after.set(b.end, added);
  }
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (drop.has(i)) continue;
    let line = lines[i];
    if (back.has(i)) {
      line = /\]\s*;?\s*$/.test(line)
        ? line.replace(/\]\s*(;?)\s*$/, " constraint=false]$1")
        : line.replace(/\s*;?\s*$/, " [constraint=false]");
    }
    out.push(line);
    const added = after.get(i);
    if (added) out.push(...added);
  }
  return out.join("\n");
}
