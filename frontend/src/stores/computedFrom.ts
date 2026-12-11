/**
 * "Computed from": the one mechanism that keeps derived views in step with
 * their inputs (#674, building on #337).
 *
 * Every input a derived view can depend on has a version: a short hash, or a
 * name. A derived view (run results, Learn results, a show_graph picture…)
 * records the versions it was computed from when it is computed. One check,
 * `changedInputs`, compares that record with the versions now: what it returns
 * is the list of inputs that changed, so a view knows both *that* it is out of
 * date and *why*. Undo back to the matching state gives matching versions, and
 * the view is current again, with no extra bookkeeping.
 *
 * The map of which view depends on which input is `docs/design/dependencies.md`.
 *
 * Rule for unknowns: an input whose version is unknown on either side (an
 * older saved run, a panel that never published it) never counts as changed.
 * A view is marked out of date only when we know something changed.
 */
import { create } from "zustand";
import { hashSource } from "@/utils/sourceHash";

/**
 * The inputs derived views depend on. Order matters: when several changed, the
 * first one here is the one a note names.
 */
export const INPUT_KEYS = [
  "code",
  "composition",
  "inputs",
  "runSettings",
  "weights",
  "learnSettings",
  "viewOptions",
] as const;

export type InputKey = (typeof INPUT_KEYS)[number];

/** The versions a derived view was computed from, or the versions now. */
export type ComputedFrom = Partial<Record<InputKey, string | null>>;

/** Plain words for each input, as a note names it. */
export const INPUT_WORDS: Record<InputKey, string> = {
  code: "the model changed",
  composition: "another composition is chosen",
  inputs: "the inputs changed",
  runSettings: "the run settings changed",
  weights: "the trained weights changed",
  learnSettings: "the learning settings changed",
  viewOptions: "the view options changed",
};

/**
 * The single currency check: which of the inputs `from` was computed from
 * have changed since. Empty means current. Unknown on either side is not a
 * change.
 */
export function changedInputs(from: ComputedFrom | null | undefined, now: ComputedFrom): InputKey[] {
  if (!from) return [];
  const out: InputKey[] = [];
  for (const key of INPUT_KEYS) {
    const was = from[key];
    const is = now[key];
    if (was == null || is == null) continue;
    if (was !== is) out.push(key);
  }
  return out;
}

/** True when nothing `from` was computed from has changed. */
export function isCurrent(from: ComputedFrom | null | undefined, now: ComputedFrom): boolean {
  return changedInputs(from, now).length === 0;
}

/**
 * A version for any plain value: a hash of its JSON. Used for inputs and
 * settings, which are small; the model's code is hashed by `cachedSourceHash`
 * instead, which remembers the last source string.
 */
export function versionOf(value: unknown): string {
  return hashSource(JSON.stringify(value ?? null));
}

/** "Out of date: the inputs changed since this run." */
export function outOfDateText(changed: InputKey[], since = "this run"): string {
  if (changed.length === 0) return "";
  const first = changed[0];
  if (first === "composition") return `Out of date: ${INPUT_WORDS.composition}.`;
  return `Out of date: ${INPUT_WORDS[first]} since ${since}.`;
}

interface InputVersionsState {
  /**
   * The versions of the inputs that panels publish (the Run panel publishes
   * `inputs` and `runSettings`, the Learn panel `learnSettings`, and the
   * trained-weights store `weights`, #672/#724). The model's code and the chosen composition
   * are read from the model store where they are checked, not kept here.
   */
  versions: ComputedFrom;
  setVersion: (key: InputKey, version: string | null) => void;
}

export const useInputVersions = create<InputVersionsState>((set) => ({
  versions: {},
  setVersion: (key, version) =>
    set((s) => (s.versions[key] === version ? s : { versions: { ...s.versions, [key]: version } })),
}));
