/**
 * A condition from the Components panel put somewhere on the graph (#770,
 * step C): on a node, where it goes; on a projection or the empty canvas, why
 * it can't, with what can be done instead. The mouse, a drop and the keyboard
 * all come here.
 */
import { useConditionPlacing, type PendingCondition } from "@/stores/conditionPlacingStore";
import { useModelStore } from "@/stores/modelStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { usePaletteStore } from "@/stores/paletteStore";
import { asksFor, conditionItem, conditionTarget, isConditionType, nodeField, pickable, type GraphNode } from "./conditionItems";
import { addCondition } from "./placeCondition";
import { afterEdits } from "./editQueue";
import { orNotify } from "./scheduleEdits";
import { findInSchedule, type NodeNames, type Schedule } from "./schedule";

export const scheduleOf = (pending: Pick<PendingCondition, "composition">, schedules: Schedule[]): Schedule | undefined =>
  schedules.find((s) => s.name === pending.composition.name && s.path.join("/") === pending.composition.path.join("/"));

/** The schedule once every change already made has landed, so one put on quickly after another is worked out from it. */
export async function settledSchedule(pending: Pick<PendingCondition, "composition">): Promise<Schedule | undefined> {
  return afterEdits("Adding the condition", async () => scheduleOf(pending, useModelStore.getState().schedules));
}
export const GONE = "The model changed, and this node or composition is no longer in it.";

const REFUSED = "condition-refused";
const say = (message: string, action?: { label: string; run: () => void }) =>
  useNotificationStore.getState().addNotification("warning", message, {
    key: REFUSED,
    ...(action ? { action: { label: action.label, testId: "condition-instead", onClick: () => { settled(); action.run(); } } } : {}),
  });
/** It found a place: why it couldn't go somewhere else is over. */
const settled = () => useNotificationStore.getState().dismissKey(REFUSED);

interface How {
  /** The variable of the node it goes by, to start from. */
  prefer?: string;
  returnFocus?: HTMLElement | null;
}

/** On a node. True when it went there, or asks for the rest; false when it can't, having said why. */
export function putConditionOn(type: string, node: GraphNode, how: How = {}): boolean {
  const at = conditionTarget(node, type, useModelStore.getState().schedules);
  if ("refusal" in at) {
    say(at.refusal);
    return false;
  }
  settled();
  const entry = conditionItem(type)!;
  const owner = { name: at.name, varName: at.varName };
  const composition = { name: at.schedule.name, path: at.schedule.path };
  if (!asksFor(entry)) {
    void orNotify((async () => {
      const schedule = await settledSchedule({ composition });
      if (!schedule) return GONE;
      const placed = await addCondition(schedule, owner, { type, args: {} });
      if (placed.done) usePaletteStore.getState().addRecentlyUsed(type);
      return placed.why ?? null;
    })());
    if (how.returnFocus?.isConnected) how.returnFocus.focus();
    return true;
  }
  useConditionPlacing.getState().start({
    type, use: entry.kind === "ordering" ? "ordering" : "node",
    composition, owner, ...how,
  });
  return true;
}

interface GraphEdge {
  id: string;
  type?: string;
  target: string;
  source: string;
  data?: unknown;
}

/** Why a line can't take it; for a projection, the node it goes to, which can. */
export function lineRefusal(edge: GraphEdge, nodes: GraphNode[], type: string): { message: string; instead?: GraphNode; name?: string; sender?: string } {
  if (edge.type === "gscEdge") return { message: "That arrow is a scheduling condition itself. Put this one on the node that waits." };
  const { schedules } = useModelStore.getState();
  const node = nodes.find((n) => n.id === edge.target);
  const at = node && conditionTarget(node, type, schedules);
  if (!node || !at || "refusal" in at) return { message: "A projection can't have a condition: PsyNeuLink runs it when the node it goes to runs." };
  const from = nodes.find((n) => n.id === edge.source);
  const sender = from && findInSchedule([at.schedule], from.data as NodeNames);
  return {
    message: `A projection can't have a condition: PsyNeuLink runs it when ${at.name} runs.`,
    instead: node, name: at.name,
    sender: sender ? at.schedule.nodes.find((n) => n.name === sender.name)?.varName ?? undefined : undefined,
  };
}

export function refuseOnLine(type: string, edge: GraphEdge, nodes: GraphNode[]): void {
  const { message, instead, name, sender } = lineRefusal(edge, nodes, type);
  say(message, instead && { label: `Put it on ${name}`, run: () => void putConditionOn(type, instead, { prefer: sender }) });
}

/**
 * On the empty canvas, or the empty inside of a composition's frame
 * (`frame`): a node is wanted; or it can end that composition's trials, if it
 * is one that can.
 */
export function refuseOnCanvas(type: string, frame?: GraphNode): void {
  const entry = conditionItem(type)!;
  const { schedules } = useModelStore.getState();
  const { label, varName } = (frame?.data ?? {}) as NodeNames;
  const inside = frame && schedules.find((s) => s.path.length > 0 && (s.name === label || (!!varName && s.varName === varName)));
  const schedule = inside ?? schedules.find((s) => s.path.length === 0);
  const ends = entry.kind === "condition" && entry.stop && schedule?.stopsEditable && schedule.nodes.length > 0;
  const how = inside ? ` For ${inside.name} itself, use its title or border.` : "";
  say(`A condition goes on a node: the one that waits.${how}${ends ? ` Or it can end a trial of ${schedule!.name}.` : ""}`, ends
    ? {
        label: "End a trial with it",
        run: () => useConditionPlacing.getState().start({ type, use: "stop", composition: { name: schedule.name, path: schedule.path }, owner: null }),
      }
    : undefined);
}

/** A click on a node while the question is open names it, if it can be named. */
export function nameNode(node: GraphNode): void {
  const { pending, click } = useConditionPlacing.getState();
  const varName = pending && nameable(pending, node, useModelStore.getState().schedules);
  if (varName) click(varName);
}

/** The variable of this node if the open question can take it, else null. */
export function nameable(pending: PendingCondition, node: GraphNode, schedules: Schedule[]): string | null {
  const entry = conditionItem(pending.type);
  const schedule = scheduleOf(pending, schedules);
  if (!entry || !nodeField(entry) || !schedule) return null;
  const at = findInSchedule([schedule], (node.data ?? {}) as NodeNames);
  return (at && pickable(schedule, entry, pending.owner?.name ?? null).find((n) => n.name === at.name)?.varName) ?? null;
}

/**
 * How a node looks while a condition is picked up, dragged, or asking for its
 * node: "valid" lights up, "invalid" is dimmed with the reason; null, as ever.
 */
export function useConditionDrop(node: GraphNode): { status: "valid" | "invalid"; reason: string | null } | null {
  const pending = useConditionPlacing((s) => s.pending);
  const type = usePaletteStore((s) => s.draggingCondition ?? (s.armed && isConditionType(s.armed.type) ? s.armed.type : null));
  const schedules = useModelStore((s) => (pending || type ? s.schedules : null));
  if (!schedules) return null;
  if (pending) {
    if (!nodeField(conditionItem(pending.type))) return null;
    return nameable(pending, node, schedules) ? { status: "valid", reason: null } : null;
  }
  const at = conditionTarget(node, type!, schedules);
  return "refusal" in at ? { status: "invalid", reason: at.refusal } : { status: "valid", reason: null };
}

