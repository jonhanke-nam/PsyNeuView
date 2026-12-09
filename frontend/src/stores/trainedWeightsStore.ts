/**
 * Which weights the open model is using (#672).
 *
 * The server keeps the weights a Learn ended with, per model, for the
 * session; every later Run and Learn uses them, as PsyNeuLink does. The
 * Learn and Run tabs say which weights are in use, and SavedWeightsNotice
 * asks about weights saved beside the model. The status comes from
 * GET /api/model/weights, and with every Learn and Run reply.
 */
import { create } from "zustand";

export interface SavedWeightsInfo {
  savedAt?: string;
  trainedAt?: string;
  epochs?: number;
  learningRate?: number | null;
  finalLoss?: number | null;
  compositionName?: string | null;
  file: string;
  projections: string[];
  codeChangedSinceSave: boolean;
}

export interface WeightsStatus {
  inUse: "code" | "learned" | "saved";
  epochs?: number;
  learningRate?: number | null;
  finalLoss?: number | null;
  trainedAt?: string;
  projections?: string[];
  codeChanged?: boolean;
  /** Learned, but the code changed since: the model runs with the code's weights. */
  setAside?: { epochs: number; origin: "learned" | "saved" };
  saved: SavedWeightsInfo | null;
  offerSaved: boolean;
  /** Set when a Learn's weights weren't kept (it diverged). */
  notKept?: string;
}

interface TrainedWeightsState {
  path: string | null;
  status: WeightsStatus | null;
  set: (path: string, status: WeightsStatus | null | undefined) => void;
  /** `execPath`: the file the next Run executes (the preview of unsaved edits, or the model). */
  refresh: (path: string | null, execPath?: string | null) => Promise<void>;
}

export const useTrainedWeights = create<TrainedWeightsState>((set, get) => ({
  path: null,
  status: null,
  set: (path, status) => {
    if (status) set({ path, status });
  },
  refresh: async (path, execPath) => {
    if (!path) {
      set({ path: null, status: null });
      return;
    }
    if (get().path !== path) set({ path, status: null });
    try {
      const resp = await fetch(`/api/model/weights?file_path=${encodeURIComponent(execPath || path)}`);
      if (!resp.ok) return;
      const status = (await resp.json()) as WeightsStatus;
      if (get().path === path) set({ status });
    } catch {
      // The line just isn't shown; nothing else depends on it.
    }
  },
}));

/** "Weights: learned (50 epochs)", in the tabs' words. */
export function weightsLabel(status: WeightsStatus | null): string {
  if (!status || status.inUse === "code") return "Weights: as written in the code";
  const n = status.epochs ?? 0;
  const epochs = `${n} epoch${n === 1 ? "" : "s"}`;
  return status.inUse === "saved" ? `Weights: trained, from the saved file (${epochs})` : `Weights: learned (${epochs})`;
}
