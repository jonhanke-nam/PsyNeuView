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
import { useInputVersions, versionOf, type ComputedFrom } from "./computedFrom";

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
  /** #882: the last learning can be undone ("Go back to the weights before this learning"). */
  canGoBack?: boolean;
  /** #882: the last learning was stopped (Stop learning, or its limit) and kept what it learned. */
  lastStopped?: boolean;
}

/**
 * The learning settings' version (#674): what a training was run with, and
 * what the Learn tab has now. Epochs and the learning rate (null: the model's
 * own); the execution mode is left out, since the one asked for and the one
 * that trained may differ.
 */
export function learnSettingsVersion(epochs: number, learningRate: number | null): string {
  return versionOf({ epochs, learningRate });
}

/**
 * The version of the weights in use (#724): a Run records it, and a Learn or a
 * Reset changes it, so a run made with other weights is out of date. The
 * code's own weights are one version; learned or saved weights are told apart
 * by when they were trained and for how long. Unknown (no status yet) is null,
 * which the one check never counts as a change.
 */
export function weightsVersion(status: WeightsStatus | null | undefined): string | null {
  if (!status) return null;
  if (status.inUse === "code") return "code";
  return versionOf({ inUse: status.inUse, trainedAt: status.trainedAt ?? null, epochs: status.epochs ?? null });
}

/** Publish the weights' version for the one check (a no-op when it is unchanged). */
function publish(status: WeightsStatus | null): void {
  useInputVersions.getState().setVersion("weights", weightsVersion(status));
}

interface TrainedWeightsState {
  path: string | null;
  status: WeightsStatus | null;
  /**
   * What the learned weights in use were computed from (#674): the code, the
   * composition and the learning settings of the last Learn, recorded by the
   * Learn tab. Null for saved weights and the code's own.
   */
  computedFrom: ComputedFrom | null;
  setComputedFrom: (path: string, from: ComputedFrom | null) => void;
  set: (path: string, status: WeightsStatus | null | undefined) => void;
  /** `execPath`: the file the next Run executes (the preview of unsaved edits, or the model). */
  refresh: (path: string | null, execPath?: string | null) => Promise<void>;
}

export const useTrainedWeights = create<TrainedWeightsState>((set, get) => ({
  path: null,
  status: null,
  computedFrom: null,
  setComputedFrom: (path, from) => set({ path, computedFrom: from }),
  set: (path, status) => {
    if (!status) return;
    set({ path, status });
    publish(status);
  },
  refresh: async (path, execPath) => {
    if (!path) {
      set({ path: null, status: null });
      publish(null);
      return;
    }
    if (get().path !== path) {
      set({ path, status: null, computedFrom: null });
      publish(null);
    }
    try {
      const resp = await fetch(`/api/model/weights?file_path=${encodeURIComponent(execPath || path)}`);
      if (!resp.ok) return;
      const status = (await resp.json()) as WeightsStatus;
      if (get().path === path) {
        set({ status });
        publish(status);
      }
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
