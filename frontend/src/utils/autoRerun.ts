/**
 * The out-of-date summary's hooks, and the automatic setting's watcher (#724).
 *
 * Automatic re-runs a view only when the setting says so (off by default), the
 * view allows it (Run results; never Learn), its last computation took less
 * than the limit, it can be redone (its inputs are valid), nothing is being
 * computed, the code in the editor builds, and typing has paused for the live
 * preview's delay. It tries once per state of the inputs: a run that fails, or
 * one that turns out slow, stays marked out of date rather than retrying.
 *
 * Nothing here runs per keystroke: the watcher wakes when a view's published
 * answer changes (which is after edits pause), and then waits out the typing
 * pause with one timer.
 */
import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { useAutoRerun, shouldAutoRerun } from "@/stores/autoRerunStore";
import { useInputVersions, versionOf } from "@/stores/computedFrom";
import { useEditorTypingStore } from "@/stores/editorTypingStore";
import { DEFAULT_LIVE_PREVIEW_MS, useLivePreviewStore } from "@/stores/livePreviewStore";
import { useModelStore } from "@/stores/modelStore";
import {
  badgedTabs,
  bringOrder,
  summarize,
  useOutOfDate,
  VIEWS,
  type SummaryItem,
  type ViewId,
  type ViewTab,
} from "@/stores/outOfDateStore";
import { record as recordActivity } from "@/utils/activityLog";
import { editorBuilt } from "@/utils/checkpoints";
import { cachedSourceHash } from "@/utils/sourceHash";

/** The summary, re-rendering only when it changes. */
export function useOutOfDateSummary(): SummaryItem[] {
  const parts = useOutOfDate(
    useShallow((s) => ({
      run: s.views.run?.because,
      learn: s.views.learn?.because,
      showgraph: s.views.showgraph?.because,
      shownTab: s.shownTab,
      panelOpen: s.panelOpen,
    })),
  );
  return useMemo(
    () =>
      summarize(
        {
          run: { because: parts.run ?? [] },
          learn: { because: parts.learn ?? [] },
          showgraph: { because: parts.showgraph ?? [] },
        },
        parts.shownTab,
        parts.panelOpen,
      ),
    [parts.run, parts.learn, parts.showgraph, parts.shownTab, parts.panelOpen],
  );
}

/** The tabs that carry an out-of-date dot. */
export function useOutOfDateTabs(): Set<ViewTab> {
  const items = useOutOfDateSummary();
  return useMemo(() => badgedTabs(items), [items]);
}

/** The state of everything a view can depend on, to try each state once. */
function inputsSignature(): string {
  const m = useModelStore.getState();
  return [cachedSourceHash(m.source), m.activeComposition ?? "", versionOf(useInputVersions.getState().versions)].join("|");
}

function codeBuilds(): boolean {
  return editorBuilt() === true && !useModelStore.getState().graphIsStale;
}

const tried: Partial<Record<ViewId, string>> = {};
let timer: ReturnType<typeof setTimeout> | null = null;

function schedule(ms = 50): void {
  if (timer !== null) clearTimeout(timer);
  timer = setTimeout(tick, ms);
}

function tick(): void {
  timer = null;
  const { mode, limitSeconds } = useAutoRerun.getState();
  if (mode !== "auto") return;
  const state = useOutOfDate.getState();
  if (state.bringing) return;
  const ids = (Object.keys(state.views) as ViewId[]).filter((id) => (state.views[id]?.because.length ?? 0) > 0);
  if (ids.length === 0) return;
  // One computation at a time; the busy flag going off wakes us again.
  if (Object.values(state.views).some((v) => v?.busy)) return;
  // Wait for typing to pause, as the live preview does.
  const pause = useLivePreviewStore.getState().delayMs || DEFAULT_LIVE_PREVIEW_MS;
  const since = Date.now() - useEditorTypingStore.getState().lastTypedAt;
  if (since < pause) {
    schedule(pause - since + 20);
    return;
  }
  const builds = codeBuilds();
  const signature = inputsSignature();
  for (const id of bringOrder(ids)) {
    const view = state.views[id]!;
    const go = shouldAutoRerun({
      mode,
      limitSeconds,
      automaticView: VIEWS[id].automatic,
      outOfDate: view.because.length > 0,
      ready: view.ready,
      busy: view.busy,
      lastMs: view.lastMs,
      codeBuilds: builds,
      alreadyTried: tried[id] === signature,
    });
    if (!go || !view.refresh) continue;
    tried[id] = signature;
    recordActivity("run", `Re-ran automatically: ${VIEWS[id].label}`, { because: view.because.join(" ") });
    void view.refresh();
    return;
  }
}

let installed = false;

/** Start the automatic setting's watcher. Idempotent; App calls it once. */
export function installAutoRerun(): void {
  if (installed) return;
  installed = true;
  useOutOfDate.subscribe((s, prev) => {
    if (s.views !== prev.views || s.bringing !== prev.bringing) schedule();
  });
  useAutoRerun.subscribe((s, prev) => {
    if (s.mode !== prev.mode || s.limitSeconds !== prev.limitSeconds) schedule();
  });
  // The code building (or not) can come after the views' answers.
  useModelStore.subscribe((s, prev) => {
    if (s.lastGoodSource !== prev.lastGoodSource || s.modelError !== prev.modelError) schedule();
  });
}
