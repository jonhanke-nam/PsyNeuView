/**
 * Whether a model run is going in the Execution tab (#880). The Run panel
 * owns the run; it publishes here so Learn can be grayed out while one is
 * going (Run and Learn lock each other both ways).
 */
import { create } from "zustand";

export const useRunActivity = create<{ running: boolean; setRunning: (running: boolean) => void }>((set) => ({
  running: false,
  setRunning: (running) => set({ running }),
}));
