/**
 * Everything out of date, in one place (#724, the marimo standard).
 *
 * Each derived view already knows whether it is out of date: it checks its
 * computed-from record with the one check, `changedInputs` (#674). This store
 * only collects those answers, so the status bar can list every view that is
 * out of date, the tabs can carry a dot, and one button can bring them all up
 * to date. It does no checking of its own: no second mechanism, and no work
 * per keystroke (a view publishes when its own answer changes, which is after
 * edits pause).
 *
 * Views stay mounted while their tab is hidden or the panel is folded, so a
 * hidden view still publishes, and the summary says it is hidden.
 *
 * The map of what each view depends on is `docs/design/dependencies.md`.
 */
import { create } from "zustand";
import type { InputKey } from "./computedFrom";

/** The derived views the summary lists, each with its one action. */
export type ViewId = "learn" | "run" | "showgraph";

/** A bottom-panel tab, by the id App uses. */
export type ViewTab = "execution" | "showgraph";

export interface ViewInfo {
  id: ViewId;
  /** As the summary names it. */
  label: string;
  /** The tab that shows it. */
  tab: ViewTab;
  /** Other tabs whose content comes from it. */
  alsoTabs: ViewTab[];
  /** May the automatic setting redo it? Learn never: training is slow and changes weights. */
  automatic: boolean;
  /**
   * Views whose result this one uses, so they are brought up to date first: a
   * Run uses the weights a Learn leaves (#672), so Learn goes before Run.
   */
  after: ViewId[];
}

export const VIEWS: Record<ViewId, ViewInfo> = {
  // #868: Run, Learn and Run State share the Execution tab.
  run: { id: "run", label: "Run results", tab: "execution", alsoTabs: [], automatic: true, after: ["learn"] },
  learn: { id: "learn", label: "Learn", tab: "execution", alsoTabs: [], automatic: false, after: [] },
  // show_graph redraws itself while its tab shows, and on opening; redrawing
  // a hidden one by itself would keep the model runner busy for nothing (#22).
  showgraph: { id: "showgraph", label: "show_graph", tab: "showgraph", alsoTabs: [], automatic: false, after: [] },
};

/** The order the summary lists them in, which is also a dependency order. */
export const VIEW_ORDER: ViewId[] = ["run", "learn", "showgraph"];

export interface ViewState {
  /** What changed since it was computed (`changedInputs`); empty when current. */
  because: InputKey[];
  /** Redo it: Run again, Learn again, Redraw. Null when it can't be redone from here. */
  refresh: (() => void | Promise<void>) | null;
  /** Can it be redone right now (inputs valid, nothing missing)? */
  ready: boolean;
  /** Is it being computed now? */
  busy: boolean;
  /** How long it last took, in ms; null when unknown. */
  lastMs: number | null;
}

const EMPTY: ViewState = { because: [], refresh: null, ready: false, busy: false, lastMs: null };

export interface SummaryItem {
  id: ViewId;
  label: string;
  tab: ViewTab;
  because: InputKey[];
  /** Its tab isn't the one showing, or the panel is folded. */
  hidden: boolean;
}

/**
 * The views out of date, in the summary's order, each saying whether it is
 * hidden. `shownTab` is the bottom panel's tab; `panelOpen` is false while the
 * panel is folded away.
 */
export function summarize(
  views: Partial<Record<ViewId, Pick<ViewState, "because">>>,
  shownTab: string | null,
  panelOpen: boolean,
): SummaryItem[] {
  return VIEW_ORDER.filter((id) => (views[id]?.because.length ?? 0) > 0).map((id) => ({
    id,
    label: VIEWS[id].label,
    tab: VIEWS[id].tab,
    because: views[id]!.because,
    hidden: !panelOpen || shownTab !== VIEWS[id].tab,
  }));
}

/** "3 out of date", for the bar and the screen-reader announcement. */
export function countText(n: number): string {
  return n === 0 ? "Everything is up to date" : `${n} out of date`;
}

/** "3 out of date: Run results · Learn · show_graph". */
export function summaryText(items: SummaryItem[]): string {
  if (items.length === 0) return countText(0);
  return `${countText(items.length)}: ${items.map((i) => i.label).join(" · ")}`;
}

/**
 * The order Bring up to date redoes `ids` in: each after the views it uses
 * (`VIEWS[id].after`), otherwise in the summary's order. A Run after a Learn,
 * so the run uses the new weights and isn't out of date again at once.
 */
export function bringOrder(ids: ViewId[]): ViewId[] {
  const want = new Set(ids);
  const out: ViewId[] = [];
  const visit = (id: ViewId, path: Set<ViewId>) => {
    if (out.includes(id) || path.has(id)) return;
    path.add(id);
    for (const dep of VIEWS[id].after) if (want.has(dep)) visit(dep, path);
    out.push(id);
  };
  for (const id of VIEW_ORDER) if (want.has(id)) visit(id, new Set());
  return out;
}

/** The estimate for redoing `ids`: the sum of their last durations, or null when any is unknown. */
export function estimateMs(views: Partial<Record<ViewId, Pick<ViewState, "lastMs">>>, ids: ViewId[]): number | null {
  let total = 0;
  for (const id of ids) {
    const ms = views[id]?.lastMs;
    if (ms == null) return null;
    total += ms;
  }
  return total;
}

/** Over this, Bring up to date asks first. */
export const CONFIRM_OVER_MS = 10_000;

/** "about 40 s", "about 2 min". */
export function durationWords(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  return s < 90 ? `about ${s} s` : `about ${Math.round(s / 60)} min`;
}

/**
 * The tabs that get a dot: each out-of-date view's tab, and the tabs whose
 * content comes from it.
 */
export function badgedTabs(items: SummaryItem[]): Set<ViewTab> {
  const out = new Set<ViewTab>();
  for (const item of items) {
    out.add(item.tab);
    for (const t of VIEWS[item.id].alsoTabs) out.add(t);
  }
  return out;
}

interface OutOfDateState {
  views: Partial<Record<ViewId, ViewState>>;
  /** The bottom panel's tab now, and whether the panel is open (App publishes both). */
  shownTab: string | null;
  panelOpen: boolean;
  /** Show a tab, unfolding the panel if need be (App registers it). */
  openTab: ((tab: ViewTab) => void) | null;
  /** Bring up to date is going through the list. */
  bringing: boolean;
  publish: (id: ViewId, patch: Partial<ViewState>) => void;
  setShown: (tab: string | null, panelOpen: boolean) => void;
  setOpenTab: (fn: ((tab: ViewTab) => void) | null) => void;
  setBringing: (on: boolean) => void;
}

function same(a: ViewState, b: Partial<ViewState>): boolean {
  for (const k of Object.keys(b) as (keyof ViewState)[]) {
    const x = a[k];
    const y = b[k];
    if (Array.isArray(x) && Array.isArray(y)) {
      if (x.join() !== y.join()) return false;
    } else if (x !== y) return false;
  }
  return true;
}

export const useOutOfDate = create<OutOfDateState>((set) => ({
  views: {},
  shownTab: null,
  panelOpen: true,
  openTab: null,
  bringing: false,
  publish: (id, patch) =>
    set((s) => {
      const was = s.views[id] ?? EMPTY;
      if (same(was, patch)) return s;
      return { views: { ...s.views, [id]: { ...was, ...patch } } };
    }),
  setShown: (tab, panelOpen) =>
    set((s) => (s.shownTab === tab && s.panelOpen === panelOpen ? s : { shownTab: tab, panelOpen })),
  setOpenTab: (fn) => set({ openTab: fn }),
  setBringing: (on) => set({ bringing: on }),
}));

/** The summary now (outside React). */
export function currentSummary(): SummaryItem[] {
  const { views, shownTab, panelOpen } = useOutOfDate.getState();
  return summarize(views, shownTab, panelOpen);
}

/** Wait until view `id` is no longer busy (or `timeoutMs` passes). */
function whenIdle(id: ViewId, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    let started = useOutOfDate.getState().views[id]?.busy ?? false;
    let unsubscribe: () => void = () => {};
    const done = () => {
      unsubscribe();
      clearTimeout(limit);
      clearTimeout(grace);
      resolve();
    };
    const limit = setTimeout(done, timeoutMs);
    // A refresh that never got going (nothing to do) settles after a moment.
    const grace = setTimeout(() => {
      if (!started) done();
    }, 1500);
    unsubscribe = useOutOfDate.subscribe((s) => {
      const busy = s.views[id]?.busy ?? false;
      if (busy) started = true;
      else if (started) done();
    });
  });
}

/**
 * Bring up to date: redo every out-of-date view that can be redone, one at a
 * time, in dependency order (`bringOrder`), each waiting for the one before.
 * A view that fails stays marked; the rest still go.
 */
export async function bringUpToDate(ids?: ViewId[]): Promise<void> {
  const store = useOutOfDate.getState();
  if (store.bringing) return;
  const todo = bringOrder(ids ?? currentSummary().map((i) => i.id));
  store.setBringing(true);
  try {
    for (const id of todo) {
      const view = useOutOfDate.getState().views[id];
      if (!view?.refresh || !view.ready || view.because.length === 0) continue;
      try {
        await view.refresh();
      } catch {
        // It stays marked out of date, with its own error shown in its tab.
      }
      await whenIdle(id, 30 * 60 * 1000);
    }
  } finally {
    useOutOfDate.getState().setBringing(false);
  }
}

/**
 * For the e2e suite only (a browser under automation, as `__pnvStalenessTest`):
 * how many times the summary's store has changed, so a test can check that
 * typing in the editor doesn't change it per keystroke (#724).
 */
if (typeof window !== "undefined" && typeof navigator !== "undefined" && navigator.webdriver) {
  let changes = 0;
  useOutOfDate.subscribe(() => {
    changes += 1;
  });
  (window as unknown as { __pnvOutOfDateTest?: unknown }).__pnvOutOfDateTest = { changes: () => changes };
}
