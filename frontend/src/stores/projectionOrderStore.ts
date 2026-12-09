/**
 * Connecting with a projection: Settings ▸ General ▸ Editing the graph (#618).
 *
 * A projection picked up in the Components panel (or dropped from it onto a
 * node) is made by clicking its two ends. Which end comes first:
 *
 * - "senderFirst" (default): the sender, then the receiver, as the arrow runs;
 * - "receiverFirst": the receiver, then the sender (the old drag gesture);
 * - "either": either end first; the direction is worked out from which way
 *   PsyNeuLink can connect them, with a small prompt when both ways can.
 *
 * Remembered per browser; inside the Mac app the app keeps `psyneuview.`
 * keys. Storage can be blocked, so every access is wrapped.
 */
import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";

export type ProjectionOrder = "senderFirst" | "receiverFirst" | "either";

export const PROJECTION_ORDER_KEY = "psyneuview.graph.projectionOrder";
export const DEFAULT_PROJECTION_ORDER: ProjectionOrder = "senderFirst";

export const PROJECTION_ORDERS: { id: ProjectionOrder; label: string }[] = [
  { id: "senderFirst", label: "Sender, then receiver" },
  { id: "receiverFirst", label: "Receiver, then sender" },
  { id: "either", label: "Either order" },
];

export function isProjectionOrder(v: unknown): v is ProjectionOrder {
  return v === "senderFirst" || v === "receiverFirst" || v === "either";
}

export function loadProjectionOrder(): ProjectionOrder {
  try {
    const stored = localStorage.getItem(PROJECTION_ORDER_KEY);
    return isProjectionOrder(stored) ? stored : DEFAULT_PROJECTION_ORDER;
  } catch {
    return DEFAULT_PROJECTION_ORDER;
  }
}

/** The role of the first node clicked (or dropped on), by the setting. */
export function firstRole(order: ProjectionOrder): "sender" | "receiver" | "either" {
  return order === "senderFirst" ? "sender" : order === "receiverFirst" ? "receiver" : "either";
}

interface State {
  order: ProjectionOrder;
  setOrder: (order: ProjectionOrder) => void;
}

export const useProjectionOrderStore = create<State>((set) => ({
  order: loadProjectionOrder(),
  setOrder: (order) => {
    try {
      localStorage.setItem(PROJECTION_ORDER_KEY, order);
    } catch {
      // Storage blocked: kept for this session only.
    }
    recordSettingChanged("projection-order", order);
    set({ order });
  },
}));
