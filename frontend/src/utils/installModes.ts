import type { ExecutionModeInfo } from "@/types/model";

/** `/api/execution-modes`: the backends this PsyNeuLink can use. */
export interface InstallModes {
  /** False until the model runner has started and said (#816). */
  known?: boolean;
  modes?: ExecutionModeInfo[];
  defaultRun?: string;
  defaultLearn?: string;
}

const ASK_AGAIN_MS = 2000;

/**
 * Ask which backends can be used, and ask again until the server knows: the
 * model runner finds out as it starts (#816). Calls `onKnown` once. Returns
 * what stops the asking.
 */
export function askInstallModes(onKnown: (data: InstallModes) => void): () => void {
  let active = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ask = () => {
    fetch("/api/execution-modes")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: InstallModes | null) => {
        if (!active || !data) return;
        if (data.known === false) timer = setTimeout(ask, ASK_AGAIN_MS);
        else onKnown(data);
      })
      .catch(() => {
        // The selector stays hidden; runs and learning use the server's default.
      });
  };
  ask();
  return () => {
    active = false;
    clearTimeout(timer);
  };
}
