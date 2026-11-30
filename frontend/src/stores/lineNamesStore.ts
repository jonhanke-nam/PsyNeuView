/**
 * Line names and their places (#508).
 *
 * Each named line publishes its drawn path and its name here as it renders;
 * LineNamePlacer places all the names at once (utils/lineNamePlacement.ts)
 * and each line reads its own name's place back. A name's place doesn't
 * change its line's path, so this never feeds back.
 */
import { create } from "zustand";
import { samePlace, type LineNamePlace } from "@/utils/lineNamePlacement";

export interface NamedLine {
  /** The line's SVG path, as drawn. */
  d: string;
  /** Its name, as shown. */
  text: string;
  /** A scheduling condition's badge (#508): drawn bold, at the text scale. */
  badge?: boolean;
}

interface LineNamesState {
  lines: Record<string, NamedLine>;
  places: Record<string, LineNamePlace>;
  /** Record a line's path and name, or forget it (null). */
  setLine: (id: string, line: NamedLine | null) => void;
  /** Take a new set of places, keeping the identity of each one unchanged. */
  setPlaces: (next: Record<string, LineNamePlace>) => void;
}

export const useLineNames = create<LineNamesState>((set, get) => ({
  lines: {},
  places: {},
  setLine: (id, line) => {
    const lines = get().lines;
    const now = lines[id];
    if (line === null ? !now : now && now.d === line.d && now.text === line.text && now.badge === line.badge) return;
    const next = { ...lines };
    if (line === null) delete next[id];
    else next[id] = line;
    set({ lines: next });
  },
  setPlaces: (next) => {
    const was = get().places;
    const merged: Record<string, LineNamePlace> = {};
    let changed = Object.keys(was).length !== Object.keys(next).length;
    for (const [id, p] of Object.entries(next)) {
      if (samePlace(was[id], p)) merged[id] = was[id];
      else { merged[id] = p; changed = true; }
    }
    if (changed) set({ places: merged });
  },
}));
