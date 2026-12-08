/**
 * Settings ▸ General ▸ GitHub ▸ Connect to GitHub (#639).
 *
 * The backend keeps the setting and enforces it: with it off, nothing
 * PsyNeuView does reaches GitHub (docs/github-connection.md). The page loads
 * it once, so each GitHub feature can say it is off before anything is
 * tried, and hands it to the Mac app, which acts on it before the page loads.
 */

import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";
import { tellMacAppGitHubConnection } from "@/utils/macAppSettings";

/** What every GitHub feature says while it is off; the backend's words. */
export const GITHUB_OFF_MESSAGE =
  "GitHub is turned off. To use it, turn on Settings ▸ General ▸ GitHub ▸ Connect to GitHub.";

/** The `reason` an API error carries when GitHub is off. */
export const GITHUB_OFF_REASON = "github_off";

interface GitHubState {
  /** On until the backend says otherwise: the default, and what an older backend means. */
  enabled: boolean;
  loaded: boolean;
  load: () => Promise<void>;
  update: (enabled: boolean) => Promise<void>;
}

export const useGitHubStore = create<GitHubState>((set, get) => ({
  enabled: true,
  loaded: false,

  load: async () => {
    try {
      const resp = await fetch("/api/settings/github");
      if (!resp.ok) return;
      const data = (await resp.json()) as { enabled?: boolean };
      const enabled = data.enabled !== false;
      set({ enabled, loaded: true });
      void tellMacAppGitHubConnection(enabled);
    } catch {
      // Unknown: the features ask the backend, which refuses when it is off.
    }
  },

  update: async (enabled) => {
    const before = get().enabled;
    set({ enabled });
    try {
      const resp = await fetch("/api/settings/github", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      if (!resp.ok) throw new Error(resp.statusText || `HTTP ${resp.status}`);
      const data = (await resp.json()) as { enabled: boolean };
      set({ enabled: data.enabled, loaded: true });
      recordSettingChanged("github-connection", data.enabled);
      void tellMacAppGitHubConnection(data.enabled);
    } catch (e) {
      set({ enabled: before });
      throw e;
    }
  },
}));

/** Whether an API error body says GitHub is off. */
export function isGitHubOff(detail: unknown): boolean {
  return !!detail && typeof detail === "object" && (detail as { reason?: unknown }).reason === GITHUB_OFF_REASON;
}

let loadAsked = false;

/** Whether GitHub is on, loading the setting the first time it is asked. */
export function useGitHubEnabled(): boolean {
  const enabled = useGitHubStore((s) => s.enabled);
  if (!loadAsked) {
    loadAsked = true;
    void useGitHubStore.getState().load();
  }
  return enabled;
}
