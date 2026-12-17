/**
 * Are the nodes outlined as show_graph outlines them (#812)? Its color and
 * its line width say what a node is for: an input is green and an output red,
 * both three times as heavy as the rest.
 *
 * Nodes only. A composition's frame is drawn in PsyNeuView's own color.
 */
import { x11Hex } from "./graphvizColours";

/** A drawn outline: its color as #rrggbb, and its width in any one unit. */
export interface Outline {
  color: string;
  width: number;
}

interface GraphvizNode {
  name: string;
  pos?: string;
  color?: string;
  penwidth?: string;
}

/** Each node's outline in show_graph's picture, from Graphviz's JSON. Frames have no `pos`. */
export function outlinesFromGraphviz(json: { objects?: GraphvizNode[] }): Map<string, Outline> {
  const out = new Map<string, Outline>();
  for (const o of json.objects ?? []) {
    if (!o.pos) continue;
    const color = o.color || "black";
    out.set(o.name, { color: (x11Hex(color) ?? color).toLowerCase(), width: Number(o.penwidth ?? 1) });
  }
  return out;
}

/** A computed CSS color, "rgb(0, 255, 0)", as #rrggbb. */
export function hexOf(css: string): string {
  const n = css.match(/[\d.]+/g);
  if (css.startsWith("#") || !n) return css.toLowerCase();
  return "#" + n.slice(0, 3).map((v) => Math.round(Number(v)).toString(16).padStart(2, "0")).join("");
}

/**
 * Compare the outlines of the nodes both pictures draw. Colors must be the
 * same. PsyNeuView's line width is a setting, so a width agrees when it is
 * heavier than the ordinary nodes' exactly where show_graph's is.
 */
export function measureOutlines(
  drawn: Map<string, Outline>,
  reference: Map<string, Outline>,
): { agree: number; nodes: number; off: string[] } {
  const both = [...drawn].flatMap(([name, d]) => {
    const r = reference.get(name);
    return r ? [{ name, d, r }] : [];
  });
  const thinnest = Math.min(...both.map(({ r }) => r.width));
  const ordinary = Math.min(...both.map(({ d }) => d.width));
  // With every node heavy in show_graph's picture, there is no ordinary one to compare with.
  const mixed = both.some(({ r }) => r.width > thinnest);
  const off: string[] = [];
  for (const { name, d, r } of both) {
    const problems: string[] = [];
    if (d.color !== r.color) problems.push(`${d.color}, show_graph ${r.color}`);
    if (mixed && d.width > ordinary !== r.width > thinnest) {
      problems.push(`line ${d.width}, show_graph ${r.width > thinnest ? "heavy" : "ordinary"}`);
    }
    if (problems.length) off.push(`${name}: ${problems.join("; ")}`);
  }
  return { agree: both.length - off.length, nodes: both.length, off };
}
