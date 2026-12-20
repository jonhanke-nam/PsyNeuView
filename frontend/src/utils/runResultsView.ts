/**
 * How the Run tab writes a run's results (#611): values as "port value" with
 * no braces, long vectors folded, the role words and the colour key, the
 * results grid's rows and columns, the timing line, and which runs came
 * before a learning. Pure, so the cards and the grid read the same way and
 * the tests can check the words.
 */

import { roleNameFor } from "@/constants/pnlTypes";

/** One named (or unnamed) number in a value. */
export interface ValuePart {
  /** The element's or port's name; null for a vector with no names. */
  name: string | null;
  /** The number, rounded as the cards round it. */
  value: string;
}

/** Rounded to 4 decimals, as the rest of the Run tab rounds. */
export function roundValue(v: unknown): string {
  if (typeof v !== "number") return String(v);
  if (!Number.isFinite(v)) return String(v);
  return String(Math.round(v * 10000) / 10000);
}

/** PsyNeuLink wraps a port's value as [[v0, v1, …]]: unwrap the one outer list. */
function flatVector(value: unknown): unknown[] | null {
  if (typeof value === "number") return [value];
  if (!Array.isArray(value)) return null;
  let v: unknown[] = value;
  while (v.length === 1 && Array.isArray(v[0])) v = v[0] as unknown[];
  return v.every((x) => typeof x === "number") ? v : null;
}

/**
 * A value as its parts: each element with its name when the names fit
 * (`red_word 1 · green_word 0`), or the bare numbers. Null for a value that
 * isn't one vector of numbers (a matrix, text): the caller writes it whole.
 */
export function valueParts(value: unknown, names?: (string | null | undefined)[] | null): ValuePart[] | null {
  const flat = flatVector(value);
  if (!flat) return null;
  const named = !!names && names.length === flat.length;
  // A name left blank shows its place instead (#827).
  return flat.map((x, i) => ({ name: named ? names![i] || String(i) : null, value: roundValue(x) }));
}

/** The parts as one line of text: "red_word 1 · green_word 0", or "1 0 0". */
export function partsText(parts: ValuePart[]): string {
  return parts.every((p) => p.name === null)
    ? parts.map((p) => p.value).join(" ")
    : parts.map((p) => (p.name === null ? p.value : `${p.name} ${p.value}`)).join(" · ");
}

/** Fold after this many values by default (a setting, #611). */
export const DEFAULT_FOLD_AFTER = 12;
export const FOLD_AFTER_RANGE = { min: 4, max: 200, step: 1, default: DEFAULT_FOLD_AFTER } as const;

/**
 * The parts shown while folded, and how many are hidden. A vector only one
 * value over the limit isn't folded: "show all" for one value saves nothing.
 */
export function foldParts<T>(parts: T[], limit: number, open: boolean): { shown: T[]; hidden: number } {
  if (open || parts.length <= limit + 1) return { shown: parts, hidden: 0 };
  return { shown: parts.slice(0, limit), hidden: parts.length - limit };
}

/** "show all 25" / "show fewer". */
export function foldButtonText(total: number, open: boolean): string {
  return open ? "show fewer" : `show all ${total}`;
}

/**
 * The role word a node's results use: input, output, input and output, or
 * internal (PsyNeuLink's NodeRole.INTERNAL, for a node that is neither), or
 * another role's own name (controller, learning, …).
 */
export function resultRole(roles: string[] | undefined): string {
  return roleNameFor(roles);
}

/** The roles in the colour key, in this order, then any others as met. */
const KEY_ORDER = ["input", "output", "input and output", "internal"];

/** The colour key's roles: the ones the shown nodes have, in a fixed order. */
export function colourKeyRoles(roles: string[]): string[] {
  const present = new Set(roles);
  const first = KEY_ORDER.filter((r) => present.has(r));
  const rest = [...present].filter((r) => !KEY_ORDER.includes(r));
  return [...first, ...rest];
}

/**
 * B6: one wording for a run's time. The whole run, as the app saw it, and the
 * part of it PsyNeuLink took: "ran in 0.6 s (0.1 s in PsyNeuLink)".
 */
export function runTimeText(totalMs: number, pnlMs?: number | null): string {
  const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
  return pnlMs != null ? `ran in ${s(totalMs)} (${s(pnlMs)} in PsyNeuLink)` : `ran in ${s(totalMs)}`;
}

/** The tooltip for the time: what each number is. */
export function runTimeTip(totalMs: number, pnlMs?: number | null): string {
  const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
  return pnlMs != null
    ? `${s(totalMs)} from pressing Run to the results, of which PsyNeuLink took ${s(pnlMs)} to run the model`
    : `${s(totalMs)} from pressing Run to the results`;
}

/** The step chip on the current trial's card: "Timestep 3 of 4 in this trial". */
export function stepChipText(stepInTrial: number, stepsInTrial: number): string {
  return `Timestep ${stepInTrial + 1} of ${stepsInTrial} in this trial`;
}

/**
 * B1: each output vector's name in the Results table. A node named once is
 * its name; a node with several output vectors is "node · PORT", the port from
 * the run (`outputPortNames`) or, for an older saved run, the node's output
 * ports in order.
 */
export function outputVectorNames(
  outputNames: string[] | undefined,
  count: number,
  portNames?: (string | null | undefined)[] | null,
  portsOf?: (node: string) => string[] | undefined,
): string[] {
  const names = Array.from({ length: count }, (_, i) => outputNames?.[i] ?? `output[${i}]`);
  const seen = new Map<string, number>();
  return names.map((name, i) => {
    const times = names.filter((n) => n === name).length;
    const k = seen.get(name) ?? 0;
    seen.set(name, k + 1);
    if (times === 1) return name;
    const port = portNames?.[i] || portsOf?.(name)?.[k];
    return port ? `${name} · ${port}` : `${name} [${k}]`;
  });
}

/** One column of the results grid: a node, given or after the trial. */
export interface GridColumn {
  /** Unique: "in:<node>" or "out:<node>". */
  key: string;
  node: string;
  /** Inputs given, or the values after the trial. */
  section: "given" | "after";
  role: string;
  /** The port names under the node's name; one per value the cell shows. */
  ports: string[];
  /** Shown unless chosen otherwise: inputs and outputs. */
  byDefault: boolean;
}

export interface GridNode {
  name: string;
  roles?: string[];
  ports?: string[];
}

/**
 * The grid's columns (#611 B): the inputs given, then every node's value
 * after the trial, in run order. Inputs and outputs show by default; internal
 * nodes (and other roles) are added through Columns.
 */
export function gridColumns(given: GridNode[], after: GridNode[]): GridColumn[] {
  const col = (n: GridNode, section: "given" | "after"): GridColumn => {
    const role = resultRole(n.roles);
    return {
      key: `${section === "given" ? "in" : "out"}:${n.name}`,
      node: n.name,
      section,
      role,
      ports: n.ports && n.ports.length > 0 ? n.ports : [""],
      byDefault: section === "given" || role === "input" || role === "output" || role === "input and output",
    };
  };
  return [...given.map((n) => col(n, "given")), ...after.map((n) => col(n, "after"))];
}

/** The columns shown: the defaults, less those hidden, plus those added. */
export function shownColumns(columns: GridColumn[], added: ReadonlySet<string>, hidden: ReadonlySet<string> = new Set()): GridColumn[] {
  return columns.filter((c) => (c.byDefault ? !hidden.has(c.key) : added.has(c.key)));
}

/**
 * A grid cell's text: the numbers (names are in the column's header), folded
 * after `limit` values with how many more.
 */
export function gridCellText(value: unknown, limit: number): string {
  const parts = valueParts(value);
  if (!parts) return value === undefined || value === null ? "—" : JSON.stringify(value);
  const { shown, hidden } = foldParts(parts, limit, false);
  const text = shown.map((p) => p.value).join(" ");
  return hidden > 0 ? `${text} … (+${hidden})` : text;
}

/**
 * #611: a run made with other weights than the ones the model has now, after
 * a learning: "before learning". `ranWith` is the weights version the run
 * recorded; `now` the version in use, and whether it is learned or saved.
 */
export function ranBeforeLearning(ranWith: string | null | undefined, now: { version: string | null; learned: boolean }): boolean {
  if (!now.learned || now.version == null) return false;
  return (ranWith ?? "code") !== now.version;
}
