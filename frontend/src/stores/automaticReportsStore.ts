/**
 * Automatic problem reports (#796), step A: the choice, and the fixed list of
 * what a report may hold. The backend keeps both (app/services/auto_reports).
 *
 * Nothing can be sent yet, so the question, the switch and "See what was
 * sent" show only in developer mode, and each says so. Turning it on here
 * isn't agreeing to send: that will be asked when sending exists.
 */
import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";
import { latestChange } from "@/utils/latestChange";
import { useUIStore } from "@/stores/uiStore";

const BASE = "/api/settings/automatic-reports";

export interface ReportFact {
  name: string;
  label: string;
  /** A list of rows, each with these facts. */
  rows?: ReportFact[];
}

export interface ReportGroup {
  name: string;
  title: string;
  /** Its line in the question and in Settings. */
  says: string;
  facts: ReportFact[];
}

export interface ReportList {
  version: number;
  groups: ReportGroup[];
  never: string[];
}

export type ReportValue = string | number | ReportRow[];
export type ReportRow = { [fact: string]: ReportValue | undefined };
export type Report = { [group: string]: ReportRow | undefined };

export interface AutomaticReportsStatus {
  on: boolean;
  /** The question has been answered. */
  asked: boolean;
  /** The random ID, while it is on. */
  id: string | null;
  /** False on a shared PsyNeuView (a container or hosted server). */
  available: boolean;
  list: ReportList;
}

interface AutomaticReportsState {
  status: AutomaticReportsStatus | null;
  error: string | null;
  saving: boolean;
  /** The question was closed without an answer: asked again at the next start. */
  later: boolean;
  /** "See what would be sent" is open. */
  lookOpen: boolean;
  load: () => Promise<void>;
  setOn: (on: boolean) => Promise<boolean>;
  newId: () => Promise<boolean>;
  setLater: () => void;
  setLookOpen: (open: boolean) => void;
}

// A reply that set off before the switch was used must not undo it (#774).
const latest = latestChange();

async function answer<T>(resp: Response): Promise<T> {
  const body = await resp.json().catch(() => null);
  if (!resp.ok) throw new Error(typeof body?.detail === "string" ? body.detail : `HTTP ${resp.status}`);
  return body as T;
}

export const useAutomaticReportsStore = create<AutomaticReportsState>((set, get) => {
  const post = async (url: string, data: object): Promise<boolean> => {
    const change = latest.change();
    set({ saving: true, error: null });
    try {
      const resp = await fetch(`${BASE}${url}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      set({ status: await answer<AutomaticReportsStatus>(resp) });
      return true;
    } catch (e) {
      set({ error: `Couldn't change the setting: ${e instanceof Error ? e.message : e}` });
      return false;
    } finally {
      change.done();
      set({ saving: false });
    }
  };
  return {
    status: null,
    error: null,
    saving: false,
    later: false,
    lookOpen: false,
    load: async () => {
      const current = latest.read();
      try {
        const status = await answer<AutomaticReportsStatus>(await fetch(BASE));
        if (current()) set({ status });
      } catch {
        // An older server, or none: the setting isn't shown.
      }
    },
    setOn: async (on) => {
      const before = get().status;
      // The switch moves at once, and back if the change is refused.
      if (before) set({ status: { ...before, on } });
      const ok = await post("", { on });
      if (ok) recordSettingChanged("automatic-reports", on ? "on" : "off");
      else set({ status: before });
      return ok;
    },
    newId: () => post("/new-id", {}),
    setLater: () => set({ later: true }),
    setLookOpen: (lookOpen) => set({ lookOpen }),
  };
});

/** Whether any of it shows: developer mode, on a PsyNeuView of one's own. */
export function useAutomaticReportsShown(): boolean {
  const developerMode = useUIStore((s) => s.developerMode);
  return useAutomaticReportsStore((s) => s.status?.available === true) && developerMode;
}

/** What has been sent, and what a report would hold now. */
export async function fetchReportPreview(): Promise<{ sent: Report[]; would_send: Report }> {
  return answer(await fetch(`${BASE}/preview`));
}
