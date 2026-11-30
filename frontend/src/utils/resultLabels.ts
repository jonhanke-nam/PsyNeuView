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

export interface LabelledTrial {
  trial: number;
  output: unknown;
  labels?: string[][];
}

export interface LabelledResults {
  results: LabelledTrial[];
  outputNames?: string[];
  nodeOutputLabels?: Record<string, string[][][]>;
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
  return `${lines.join("\n")}\n`;
}
