/**
 * Which nodes show the nearest output label for a value that matches none
 * exactly (#541): `≈ red`, fainter than PsyNeuLink's own label, with the
 * distance in its tooltip.
 *
 * Off by default, one switch per node, set in the node's Inspector under its
 * output labels. With it off, the display is exactly what PsyNeuLink reports.
 * Kept in the model's layout file (`nearLabels` in `.pnlview.json`, keyed by
 * node name, only nodes that have it on), like the other per-node view
 * settings. Saving goes through `utils/nearLabelSave.ts`, which knows the
 * open file (so this store needn't import modelStore, which hydrates it).
 */

import { create } from "zustand";
import { valueViewKey } from "@/stores/valueViewStore";

/** Only well-formed entries from a layout file: `{node: true}`. */
export function sanitizeNearLabels(raw: unknown): Record<string, true> {
  const out: Record<string, true> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [node, on] of Object.entries(raw as Record<string, unknown>)) {
    if (on === true) out[node] = true;
  }
  return out;
}

interface NearLabelState {
  on: Record<string, true>;
  set: (node: string, on: boolean) => void;
  /** Replace every choice, from a loaded layout file. */
  hydrate: (raw: unknown) => void;
}

export const useNearLabels = create<NearLabelState>((set) => ({
  on: {},
  set: (node, on) =>
    set((s) => {
      const next = { ...s.on };
      if (on) next[valueViewKey(node)] = true;
      else delete next[valueViewKey(node)];
      return { on: next };
    }),
  hydrate: (raw) => set({ on: sanitizeNearLabels(raw) }),
}));

/** True when the switch is on for a node, by any of its names. */
export function nearLabelsOn(
  on: Record<string, true>,
  ...names: (string | null | undefined)[]
): boolean {
  return names.some((n) => !!n && (on[n] || on[valueViewKey(n)]));
}
