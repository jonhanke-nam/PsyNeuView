/**
 * Model actions in the node context menu, kept in one list (#657).
 *
 * The node menu (NodeContextMenu.tsx) has its own view items — Expand,
 * Inspect, Rename, Delete. Actions that change the model around the selected
 * nodes ("Add learning to this pathway…", and next "Add a controller…" (#658)
 * and "Add port") go here instead, each one saying for itself whether it
 * applies to what was clicked, so the menu doesn't grow a special case per
 * feature. They show for one node and for a multi-selection alike.
 *
 * To add one: write a `NodeMenuAction` and put it in `NODE_MENU_ACTIONS`. If
 * its `label` reads a store, list that store's hook in `useNodeMenuActions`
 * so the menu redraws when the store changes.
 */

import { useEffect } from "react";

import { useModelStore } from "@/stores/modelStore";
import {
  learningTouching,
  canAddLearningToSelection,
  openAddLearningForSelection,
  pathwayNode,
  removeLearning,
  useLearningCalls,
} from "@/utils/learningPathway";

/** What the menu was opened on. */
export interface NodeMenuContext {
  /** The node clicked. */
  nodeId: string;
  /** Every selected node, the clicked one included (just it, for one node). */
  selectionIds: string[];
}

export interface NodeMenuAction {
  id: string;
  /** The item's text, or null when it doesn't apply here. */
  label: (ctx: NodeMenuContext) => string | null;
  run: (ctx: NodeMenuContext) => void;
}

function declaredMechanisms(ids: string[]) {
  const { nodes } = useModelStore.getState();
  return ids.map((id) => pathwayNode(nodes.find((n) => n.id === id) as never)).filter((p) => p !== null);
}

const addLearning: NodeMenuAction = {
  id: "add-learning",
  // Offered only when some learning type fits: never an action that can only fail.
  label: (ctx) => {
    if (!canAddLearningToSelection(ctx.selectionIds)) return null;
    return ctx.selectionIds.length === 1 ? "Add learning to this node…" : "Add learning to this pathway…";
  },
  run: (ctx) => openAddLearningForSelection(ctx.selectionIds),
};

const removeLearningAction: NodeMenuAction = {
  id: "remove-learning",
  label: (ctx) => {
    const vars = declaredMechanisms(ctx.selectionIds).map((m) => m!.varName);
    const { calls, enabledNodes } = useLearningCalls.getState();
    const t = learningTouching(vars, calls, enabledNodes);
    if (t.calls.length === 0 && t.nodes.length === 0) return null;
    return t.calls.length > 0 ? "Remove learning from this pathway" : "Remove learning from this node";
  },
  run: (ctx) => {
    const vars = declaredMechanisms(ctx.selectionIds).map((m) => m!.varName);
    const { calls, enabledNodes } = useLearningCalls.getState();
    const t = learningTouching(vars, calls, enabledNodes);
    void removeLearning(t.calls, t.nodes);
  },
};

export const NODE_MENU_ACTIONS: NodeMenuAction[] = [addLearning, removeLearningAction];

/** The actions that apply to this context, with their labels. */
export function useNodeMenuActions(ctx: NodeMenuContext): { action: NodeMenuAction; label: string }[] {
  // What the code already adds, for "Remove learning" (read once per change).
  const source = useModelStore((s) => s.source);
  useEffect(() => {
    if (source) void useLearningCalls.getState().refresh(source);
  }, [source]);
  // Redraw when what the labels read changes.
  useLearningCalls((s) => s.calls);
  useLearningCalls((s) => s.enabledNodes);
  useModelStore((s) => s.nodes);
  const out: { action: NodeMenuAction; label: string }[] = [];
  for (const action of NODE_MENU_ACTIONS) {
    const label = action.label(ctx);
    if (label) out.push({ action, label });
  }
  return out;
}
