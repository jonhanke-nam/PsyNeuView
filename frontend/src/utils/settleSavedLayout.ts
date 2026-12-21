/**
 * Once saved positions are applied and the nodes drawn (GraphCanvas, #420):
 * nudge apart any two nodes on top of each other, and put each learned
 * projection's diamond (#469) between its ends, clear of every node, at its
 * drawn size.
 *
 * It works on the store's nodes, the ones it writes back to. It used to work
 * on the canvas's own copy of them, which can still hold the layout shown
 * before: right after a switch from Like show_graph to Custom, the diamond was
 * placed among show_graph's positions, and only it was written back, onto a
 * graph whose other nodes were already at their saved places. On Montague
 * with learning shown that put the diamond on the Learning Mechanism, at
 * exactly (180.669, 509.045): CI runs 50700120793, 50783496672 and
 * 50841589137 (#952).
 */

import type { Node } from "@xyflow/react";
import { useModelStore } from "@/stores/modelStore";
import { isLearnedProjectionNode, placeLearnedProjections } from "./learnedProjections";
import { separateOverlappingNodes } from "./nodeOverlap";

/**
 * Settle the store's nodes at `size` (each node's drawn size). Returns the ids
 * of the nodes nudged apart (for the notice), or null when nothing moved.
 */
export function settleSavedLayout(size: (n: Node) => { w: number; h: number }): string[] | null {
  const store = useModelStore.getState();
  const copies = store.nodes.map((n) => ({ ...n }));
  const moved = separateOverlappingNodes(copies, size);
  const before = new Map(copies.filter(isLearnedProjectionNode).map((n) => [n.id, n.position]));
  placeLearnedProjections(copies, store.edges, size);
  const shifted = new Set(
    copies
      .filter((n) => before.has(n.id) && (before.get(n.id)!.x !== n.position.x || before.get(n.id)!.y !== n.position.y))
      .map((n) => n.id),
  );
  if (moved.length === 0 && shifted.size === 0) return null;
  const at = new Map(copies.filter((n) => moved.includes(n.id) || shifted.has(n.id)).map((n) => [n.id, n.position]));
  useModelStore.setState({
    nodes: store.nodes.map((n) => (at.has(n.id) ? { ...n, position: at.get(n.id)! } : n)),
  });
  return moved;
}
