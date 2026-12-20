/**
 * A run's results by PsyNeuLink output label (#459, step 3).
 *
 * The backend reads each trial's output labels with PsyNeuLink's
 * `get_output_labels(context=comp)` and sends:
 *
 * - `results[t].labels`: one list per output vector (in `outputNames` order)
 *   of the labels its value matches; `[]` when none does;
 * - `nodeOutputLabels`: `{node: [per trial: [per output port: labels]]}`, for
 *   the per-trial cards, which show every node.
 *
 * A list's first label is the one PsyNeuLink reads the value as; any others
 * stand for the same value. Both fields are absent when no node has output
 * labels, and on runs from before #459, so every reader here copes with that.
 */

import type { LabelsDicts } from "@/types/model";
import { portLabels, type PortLabel, type TrialInput } from "@/utils/pnlLabels";

export interface LabelledTrial {
  trial: number;
  output: unknown;
  labels?: string[][];
}

export interface LabelledResults {
  results: LabelledTrial[];
  outputNames?: string[];
  nodeOutputLabels?: Record<string, string[][][]>;
  /** #799: its trial was stopped at the limit on passes. */
  stopped?: { trial: number; message: string } | null;
}

/** The text shown beside a value: `red`, or `red / warm` when several labels match. */
export function outputLabelText(labels: string[] | null | undefined): string | null {
  if (!labels || labels.length === 0) return null;
  return labels.join(" / ");
}

/** The tooltip for a label: which label PsyNeuLink reads, and which others match. */
export function outputLabelTitle(labels: string[]): string {
  const [first, ...others] = labels;
  const base = `PsyNeuLink output label: this value is "${first}"`;
  if (others.length === 0) return `${base}.`;
  return `${base}. ${others.map((o) => `"${o}"`).join(", ")} ${others.length === 1 ? "stands" : "stand"} for the same value.`;
}

/** The labels of output vector `i` in one trial's result. */
export function resultVectorLabels(trial: LabelledTrial | undefined, i: number): string[] {
  const labels = trial?.labels?.[i];
  return Array.isArray(labels) ? labels : [];
}

/**
 * A node's output labels for one trial, per output port. Node names may carry
 * PsyNeuLink's `-N` suffix on either side, so both forms are tried.
 */
export function nodeTrialLabels(
  results: LabelledResults,
  node: string,
  trialPos: number,
): string[][] | null {
  const byNode = results.nodeOutputLabels;
  if (!byNode) return null;
  const bare = node.replace(/-\d+$/, "");
  const series =
    byNode[node] ??
    byNode[bare] ??
    Object.entries(byNode).find(([k]) => k.replace(/-\d+$/, "") === bare)?.[1];
  const perPort = series?.[trialPos];
  return Array.isArray(perPort) ? perPort : null;
}

/** True when any result in the run has a label to show. */
export function hasResultLabels(results: LabelledResults): boolean {
  return results.results.some((r) => r.labels?.some((l) => l.length > 0));
}

function flatNumbers(value: unknown): unknown[] {
  if (Array.isArray(value)) return value.flatMap(flatNumbers);
  return [value];
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Split a trial's output into its output vectors (one per output_CIM port), as the Results table does. */
function vectors(output: unknown): unknown[] {
  if (!Array.isArray(output)) return [[output]];
  if (output.length > 0 && output.every((el) => Array.isArray(el))) return output;
  return [output];
}

/**
 * The results as CSV: one row per trial and output vector, with the output's
 * name, its label (`red`, or `red / warm`; empty when none matches) and one
 * column per number.
 */
export function resultsCsv(results: LabelledResults): string {
  const rows = results.results.map((r) =>
    vectors(r.output).map((vec, i) => ({
      trial: r.trial + 1,
      output: results.outputNames?.[i] ?? `output[${i}]`,
      label: outputLabelText(resultVectorLabels(r, i)) ?? "",
      values: flatNumbers(vec),
    })),
  ).flat();
  const width = rows.reduce((n, row) => Math.max(n, row.values.length), 0);
  const header = ["trial", "output", "label", ...Array.from({ length: width }, (_, i) => `value_${i}`)];
  const lines = [header.join(",")];
  for (const row of rows) {
    lines.push([row.trial, row.output, row.label, ...row.values].map(csvCell).join(","));
  }
  // #799: a run that was stopped says so here too, in a row of the trial that didn't end.
  if (results.stopped) lines.push([results.stopped.trial, results.stopped.message].map(csvCell).join(",") + ",".repeat(width + 1));
  return `${lines.join("\n")}\n`;
}

function numbers(value: unknown): number[] | null {
  const flat = flatNumbers(value);
  return flat.every((n) => typeof n === "number" && Number.isFinite(n)) ? (flat as number[]) : null;
}

/** PsyNeuLink's test for a value matching a label: numpy's `allclose`, same length. */
function allClose(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) <= 1e-8 + 1e-5 * Math.abs(b[i]));
}

/**
 * The output labels a port's value matches, as the backend matches them
 * (#540): every label whose value equals this one to within rounding. Run
 * State uses it for the value at a step, which inside a trial need not be
 * the value the trial ends with.
 */
export function matchingLabels(value: unknown, labels: PortLabel[]): string[] {
  const nums = numbers(value);
  if (!nums || nums.length === 0) return [];
  return labels.filter((l) => l.value !== null && allClose(nums, numbers(l.value) ?? [])).map((l) => l.label);
}

/**
 * The nearest output label to a value that matches none exactly (#541).
 *
 * Shown only on a node whose "nearest label" switch is on, as `≈ red`, and
 * never as PsyNeuLink's answer: PsyNeuLink names a value only when it equals
 * a label's value. `labels` is every label at the smallest distance; several
 * only when they stand for the same value (`red` and `warm` both `[1, 0]`).
 */
export interface NearLabel {
  labels: string[];
  /** Euclidean distance from the value to the labels' value. */
  distance: number;
  /** The labels' value, flattened, for the tooltip. */
  value: number[];
}

/**
 * The nearest output label to `value`, by Euclidean distance (the square root
 * of the summed squared differences, element by element), or null when there
 * is no hint to give:
 *
 * - the value matches a label exactly (PsyNeuLink's own label shows instead);
 * - the port has no labels, or none of the value's length;
 * - the value isn't plain numbers;
 * - two labels with different values are equally near (a tie: neither is
 *   named, as either would claim more than the numbers say).
 */
export function nearestLabel(value: unknown, labels: PortLabel[]): NearLabel | null {
  const nums = numbers(value);
  if (!nums || nums.length === 0) return null;
  const candidates: { label: string; value: number[]; distance: number }[] = [];
  for (const l of labels) {
    const v = l.value === null ? null : numbers(l.value);
    if (!v || v.length !== nums.length) continue;
    if (allClose(nums, v)) return null;
    candidates.push({ label: l.label, value: v, distance: Math.hypot(...nums.map((x, i) => x - v[i])) });
  }
  if (candidates.length === 0) return null;
  const best = Math.min(...candidates.map((c) => c.distance));
  const nearest = candidates.filter((c) => c.distance - best <= 1e-12 * Math.max(1, best));
  const first = nearest[0];
  if (nearest.some((c) => !allClose(c.value, first.value))) return null;
  return { labels: nearest.map((c) => c.label), distance: best, value: first.value };
}

/** A distance as the tooltip shows it: three significant figures, `0.0283`. */
export function distanceText(d: number): string {
  if (d === 0) return "0";
  return String(Number(d.toPrecision(3)));
}

/** The text shown for a near label: `≈ red`, or `≈ red / warm`. */
export function nearLabelText(near: NearLabel): string {
  return `≈ ${near.labels.join(" / ")}`;
}

/** The tooltip for a near label: how near, how measured, and that it isn't PsyNeuLink's label. */
export function nearLabelTitle(near: NearLabel): string {
  const [first, ...others] = near.labels;
  const value = `[${near.value.map((v) => String(v)).join(", ")}]`;
  const also = others.length > 0 ? ` (${others.map((o) => `"${o}"`).join(", ")} ${others.length === 1 ? "stands" : "stand"} for the same value)` : "";
  return (
    `Closest label: ${first}, distance ${distanceText(near.distance)}${also}. ` +
    `The distance is Euclidean: the square root of the summed squared differences from ${first}'s value ${value}. ` +
    "Not PsyNeuLink's label: PsyNeuLink names a value only when it matches a label exactly. " +
    "Shown because \"Show the nearest label\" is on for this node, in the Inspect tab."
  );
}

/**
 * The label typed for each of a node's input ports on one trial (#540), from
 * the inputs the run was sent: `["red"]` for a one-port node given `red`,
 * `[null, "go"]` when only the second of two ports was given a label. Null
 * when the trial was given no label at all.
 */
export function typedInputLabels(
  sent: TrialInput[] | undefined,
  trialPos: number,
  nPorts: number,
): (string | null)[] | null {
  const value = sent?.[trialPos];
  if (value === undefined) return null;
  const perPort: (string | null)[] =
    nPorts > 1 && Array.isArray(value)
      ? value.map((v) => (typeof v === "string" ? v : null))
      : [typeof value === "string" ? value : null];
  return perPort.some((l) => l !== null) ? perPort : null;
}

/** What the label lookups below need to know about a node. */
export interface LabelledNode {
  label?: string;
  varName?: string;
  labelsDicts?: LabelsDicts | null;
  inputPorts?: unknown[];
  outputPorts?: unknown[];
}

/**
 * The output labels one port's value at a step matches (#540). Run State and
 * the value pills on the graph (#588) both read labels this way.
 */
export function stepOutputLabels(node: LabelledNode | undefined, value: unknown, port: number): string[] {
  return matchingLabels(value, portLabels(node?.labelsDicts, "output", port));
}

/**
 * The label typed for each of a node's input ports on one trial (#540), looked
 * up in the run's inputs by the node's variable name, then by `name` (the node
 * name without PsyNeuLink's `-N` suffix).
 */
export function stepInputLabels(
  node: LabelledNode | undefined,
  name: string,
  trialInputs: Record<string, TrialInput[]> | undefined,
  trial: number,
): (string | null)[] | null {
  const sent = (node?.varName && trialInputs?.[node.varName]) || trialInputs?.[name];
  return typedInputLabels(sent || undefined, trial, node?.inputPorts?.length ?? 1);
}

/**
 * The labels a value pill on the graph shows beside a node's value (#588), as
 * Run State does: the output labels the value matches (each port's, for a node
 * with several), and the labels its trial was given (an input node). Exact
 * matches only; a value near a label shows none.
 */
export function pillLabels(
  node: LabelledNode | undefined,
  name: string,
  value: unknown,
  trialInputs: Record<string, TrialInput[]> | undefined,
  trial: number | null,
): { output: string[]; input: string | null } {
  const nOut = node?.outputPorts?.length ?? 1;
  const perPort =
    nOut > 1 && Array.isArray(value) && value.length === nOut
      ? value.map((v, i) => stepOutputLabels(node, v, i))
      : [stepOutputLabels(node, value, 0)];
  const output = [...new Set(perPort.flat())];
  const typed = trial === null ? null : stepInputLabels(node, name, trialInputs, trial);
  const given = typed?.filter((l): l is string => l !== null) ?? [];
  return { output, input: given.length > 0 ? given.join(", ") : null };
}
