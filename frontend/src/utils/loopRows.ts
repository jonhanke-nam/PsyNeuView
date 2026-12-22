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
 * `loopLevels` is the rule; layout.ts's `loopRowsByGroup` applies it to
 * Layered (#915). Like show_graph does not: it keeps PsyNeuLink's show_graph
 * arrangement exactly, loop nodes on the top row and all (#950, #987).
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
