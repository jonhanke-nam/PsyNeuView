/**
 * An updated reference layout, waiting for the user's answer (#524).
 *
 * The open routes say, in `layoutUpdate`, when a Reference Model (or the
 * Library model declared as one) opened with a saved layout that an updated
 * reference layout should be offered for (by contents, not dates: #861). LayoutUpdateNotice asks; nothing changes until
 * the user answers. Closing it with × only hides it until the next open.
 */
import { create } from "zustand";

export interface LayoutUpdate {
  /** The model it is about. */
  path: string;
  /** When the user's layout was saved, ISO. */
  savedAt: string;
  /**
   * The fingerprint of the reference layout offered (#861): the answer is for
   * this one, whatever was saved since.
   */
  reference?: string;
}

interface LayoutUpdateState {
  offer: LayoutUpdate | null;
  /** From an open's response: shows the question, or clears an old one. */
  noteOpen: (path: string, layoutUpdate: { savedAt?: string; reference?: string } | null | undefined) => void;
  clear: () => void;
}

export const useLayoutUpdateStore = create<LayoutUpdateState>((set) => ({
  offer: null,
  noteOpen: (path, layoutUpdate) =>
    set({
      offer: layoutUpdate?.savedAt
        ? { path, savedAt: layoutUpdate.savedAt, ...(layoutUpdate.reference ? { reference: layoutUpdate.reference } : {}) }
        : null,
    }),
  clear: () => set({ offer: null }),
}));

/** "Oct 6" (with the year when it isn't this one). */
export function savedOn(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "an earlier date";
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}
