/**
 * Which lines of the model's code belong to a node.
 *
 * `findDeclEndLine` is how the code editor finds a declaration's last line,
 * for the amber band behind a selected node (from a start line in `lineMap`,
 * matching parentheses from the first `(`). `stepCodeRanges` uses the same
 * mapping for the nodes firing at the current trace step (#612), so the
 * editor marks the code of what the graph marks.
 */
import { ranAtStep } from "./stepHighlight";

/**
 * Given the source and a start line (1-based), find the end line of the
 * declaration block by matching parentheses from the opening `(`.
 */
export function findDeclEndLine(source: string, startLine: number): number {
  const lines = source.split("\n");
  let depth = 0;
  let foundOpen = false;

  for (let i = startLine - 1; i < lines.length; i++) {
    for (const ch of lines[i]) {
      if (ch === "(") {
        depth++;
        foundOpen = true;
      } else if (ch === ")") {
        depth--;
        if (foundOpen && depth === 0) {
          return i + 1; // 1-based
        }
      }
    }
  }
  return startLine; // fallback: just the one line
}

/** What a graph node needs for this: the names it goes by. */
export interface StepCodeNode {
  data?: unknown;
}

/** A run of lines, 1-based and inclusive. */
export interface LineRange {
  from: number;
  to: number;
}

/**
 * The code lines of every node that fires at `step` of `trace`: each node's
 * declaration, found as for a selected node. Empty when not stepping (`step`
 * null), at a step nobody fires, or for a node with no line in `lineMap`.
 * A collapsed composition fires when any node inside it does (its
 * `memberNames`), as on the graph (MechanismNode). Sorted, without repeats.
 */
export function stepCodeRanges(
  trace: readonly (readonly string[])[],
  step: number | null,
  nodes: readonly StepCodeNode[],
  lineMap: Readonly<Record<string, number>>,
  source: string,
): LineRange[] {
  if (step === null) return [];
  const out = new Map<number, LineRange>();
  for (const node of nodes) {
    const d = (node.data ?? {}) as { varName?: string; label?: string; memberNames?: string[] };
    if (!d.varName) continue;
    const start = lineMap[d.varName];
    if (!start) continue;
    if (!ranAtStep(trace, step, [d.varName, d.label, ...(d.memberNames ?? [])])) continue;
    out.set(start, { from: start, to: findDeclEndLine(source, start) });
  }
  return [...out.values()].sort((a, b) => a.from - b.from);
}
