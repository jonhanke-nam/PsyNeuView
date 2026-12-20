/**
 * The rc5 run plots (#615): what the node picker offers, how a chosen node is
 * drawn, and the exports that go with it. The drawing is
 * components/inspector/NodePlots.tsx, AnswersChart.tsx and the Learn panel;
 * the logic is here, so it can be tested.
 *
 *  - **A, the picker**: every logged node, grouped by role (Inputs, Outputs,
 *    Inside the model), plus what the model logs itself besides `value`
 *    (Botvinick's `DECISION ENERGY`), named as PsyNeuLink names them. One
 *    small chart per choice, each on its own scale; element chips choose up
 *    to five elements of a vector.
 *  - **B, the heatmap**: a node of more than ten elements is drawn as trial ×
 *    element, shaded as the app's value grids are (light low, dark high;
 *    centred on 0 when it goes negative).
 *  - **C, answers**: outputs against targets and accuracy by epoch in Learn;
 *    in Run, an output's PsyNeuLink labels by trial, against an expected
 *    answer read from an input's labels.
 *  - **Export**: YAML in PsyNeuLink's own shape (Trial, Pass, Time_step,
 *    value, counted from 0 as PsyNeuLink counts them), with the model, the
 *    PsyNeuLink version and the run call; and a PsyNeuLink snippet that reads
 *    the same values from the nodes' logs.
 */

import { dump } from "js-yaml";
import type { ModelLabels } from "./labels";
import { logSeries } from "./logSeries";
import { findChartNode, nodeValueSeries, portElementNames, type ChartNode, type ChartSeries } from "./chartSeries";
import { gridScale } from "./valueGrid";
import { paletteColor } from "./paletteColor";
import { outputLabelText } from "./resultLabels";

/** A node's log as the run sends it (#514, #615). */
export interface PlotLog {
  trials: number[];
  values: unknown[];
  /** PsyNeuLink's Pass and Time_step of each entry, within its trial. */
  passes?: number[];
  timeSteps?: number[];
  /** What the model logs itself besides `value`, aligned with `trials`. */
  items?: Record<string, unknown[]>;
}

export interface PlotRun {
  logs: Record<string, PlotLog>;
  nodeOutputLabels?: Record<string, string[][][]>;
}

export type PlotGroup = "Inputs" | "Outputs" | "Inside the model";
export const PLOT_GROUPS: PlotGroup[] = ["Inputs", "Outputs", "Inside the model"];

/** One thing the picker offers: a node's value, or an item the model logs. */
export interface PlotItem {
  /** Unique: `decision` or `response › DECISION ENERGY`. */
  key: string;
  /** The node, without PsyNeuLink's `-N`. */
  node: string;
  /** The node's variable in the code, for the snippet. */
  varName?: string;
  /** `value`, or the logged item's own name. */
  item: string;
  /** The chart's title: `decision`, or `response: DECISION ENERGY`. */
  title: string;
  group: PlotGroup;
  /** Logged by the model itself, not by PsyNeuView. */
  own: boolean;
  series: ChartSeries[];
}

/** A node of more than this many elements is drawn as a heatmap by default (#615 B). */
export const HEATMAP_ABOVE = 10;
/** The most elements drawn as lines at once; chips choose which. */
export const MAX_LINES = 5;

const bare = (name: string) => name.replace(/-\d+$/, "");

function groupOf(node: (ChartNode & { roles?: string[] }) | undefined): PlotGroup {
  const roles = (node?.roles ?? []).map((r) => r.toUpperCase());
  if (roles.includes("OUTPUT")) return "Outputs";
  if (roles.includes("INPUT")) return "Inputs";
  return "Inside the model";
}

/** PsyNeuLink's Pass and Time_step, put on each series of a log. */
function withTime(series: ChartSeries[], log: PlotLog): ChartSeries[] {
  if (!log.passes && !log.timeSteps) return series;
  return series.map((s) => ({ ...s, passes: log.passes, timeSteps: log.timeSteps }));
}

/**
 * What the picker offers: every logged node's value, then each item the
 * model logs itself, grouped by the node's role. A node without any value in
 * this run is left out.
 */
export function plotItems(
  run: PlotRun,
  nodes: readonly (ChartNode & { roles?: string[] })[],
  modelLabels: ModelLabels | null | undefined,
): PlotItem[] {
  const out: PlotItem[] = [];
  for (const [key, log] of Object.entries(run.logs ?? {})) {
    const node = findChartNode(nodes, key) as (ChartNode & { roles?: string[] }) | undefined;
    const name = bare(key);
    const group = groupOf(node);
    const series = withTime(
      nodeValueSeries({ logs: { [key]: log }, nodeOutputLabels: run.nodeOutputLabels }, nodes, modelLabels),
      log,
    );
    if (series.length > 0) {
      out.push({ key: name, node: name, varName: node?.varName, item: "value", title: name, group, own: false, series });
    }
    for (const [item, values] of Object.entries(log.items ?? {})) {
      const ls = logSeries(values);
      if (!ls) continue;
      const title = `${name}: ${item}`;
      const keys = [node?.varName, node?.label, key, name].filter((k): k is string => !!k);
      const p = node?.outputPorts?.findIndex((pt) => pt.name === item) ?? -1;
      const x = log.trials.map((t) => t + 1);
      const itemSeries: ChartSeries[] = ls.places.map(({ element, width }, k) => {
        const names = p >= 0 ? portElementNames(modelLabels, keys, node?.outputPorts, p, width) : null;
        const place = width > 1 ? `${title}[${element}]` : title;
        const named = names?.[element]?.trim() || null;
        return {
          name: named ?? place,
          hover: named ? `${named} (${place})` : place,
          node: name,
          port: item,
          element: named ?? String(element),
          x,
          y: ls.series[k],
        };
      });
      out.push({ key: `${name} › ${item}`, node: name, varName: node?.varName, item, title, group, own: true, series: withTime(itemSeries, log) });
    }
  }
  return out;
}

/**
 * What is chosen when a run first shows: what the model logs itself, since
 * its author chose it; with nothing of the kind, nothing (the Composition
 * Output above already shows the outputs).
 */
export function defaultChoice(items: readonly PlotItem[]): string[] {
  return items.filter((i) => i.own).map((i) => i.key);
}

/** How a chosen node is drawn at first: a heatmap above ten elements, else lines. */
export function defaultView(item: PlotItem): "lines" | "heatmap" {
  return item.series.length > HEATMAP_ABOVE ? "heatmap" : "lines";
}

/** The series to draw as lines: the chosen elements (the first five by default), at most five. */
export function chosenSeries(series: readonly ChartSeries[], chosen: readonly number[] | null): ChartSeries[] {
  const pick = chosen ?? series.slice(0, MAX_LINES).map((_, i) => i);
  return pick
    .filter((i) => i >= 0 && i < series.length)
    .slice(0, MAX_LINES)
    .map((i, k) => ({ ...series[i], colorIndex: k }));
}

/**
 * A series with one point per trial: the value at the end of each trial
 * (a node that runs several times in a trial logs several).
 */
export function endOfTrial(s: ChartSeries): { x: number[]; y: (number | null)[] } {
  const x: number[] = [];
  const y: (number | null)[] = [];
  s.x.forEach((t, k) => {
    if (s.x[k + 1] === t) return;
    x.push(t);
    y.push(s.y[k]);
  });
  return { x, y };
}

/**
 * The heatmap of some series (#615 B): one row per element, one column per
 * trial, shaded by the value grids' rule. Element 0 on top.
 */
export function heatmapTrace(series: readonly ChartSeries[]): Record<string, any> {
  const rows = series.map(endOfTrial);
  const x = rows[0]?.x ?? [];
  const z = rows.map((r) => r.y);
  const scale = gridScale(z.flat().filter((v): v is number => typeof v === "number"));
  const low = paletteColor("--pnv-grid-low");
  const high = paletteColor("--pnv-grid-high");
  const colorscale =
    scale.kind === "diverging"
      ? [
          [0, paletteColor("--pnv-grid-neg")],
          [0.5, paletteColor("--pnv-grid-mid")],
          [1, high],
        ]
      : [
          [0, low],
          [1, high],
        ];
  const [zmin, zmax] = scale.kind === "diverging" ? [-scale.max, scale.max] : [scale.min, scale.max];
  return {
    type: "heatmap",
    x,
    y: series.map((s) => s.name),
    z,
    zmin,
    zmax,
    colorscale,
    xgap: x.length > 60 ? 0 : 1,
    ygap: series.length > 40 ? 0 : 1,
    colorbar: { thickness: 10, len: 1, outlinewidth: 0 },
    customdata: series.map((s, r) =>
      rows[r].x.map((t, c) => `${s.hover}<br>Trial ${t}: ${rows[r].y[c] === null ? "no value" : rows[r].y[c]}`),
    ),
    hovertemplate: "%{customdata}<extra></extra>",
  };
}

/** The heatmap's height: room for each element's row, within bounds. */
export function heatmapPlotHeight(rows: number): number {
  return Math.max(90, Math.min(420, rows * 14));
}

function counted(series: ChartSeries, key: "passes" | "timeSteps"): number[] | undefined {
  const v = series[key];
  return v && v.length === series.x.length ? v : undefined;
}

/**
 * The chart's data as YAML, in PsyNeuLink's own shape (#615): per series, the
 * Trial, Pass and Time_step of each value, counted from 0 as PsyNeuLink's
 * `log.nparray_dictionary()` counts them, with the model, the PsyNeuLink
 * version and the call that ran it.
 */
export function plotYaml(opts: {
  chart: string;
  model?: string | null;
  psyneulink?: string | null;
  call?: string | null;
  series: readonly ChartSeries[];
}): string {
  const doc: Record<string, unknown> = {
    chart: opts.chart,
    model: opts.model ?? null,
    psyneulink: opts.psyneulink ?? null,
    call: opts.call ?? null,
    counted_from: 0,
    series: opts.series.map((s) => {
      const passes = counted(s, "passes");
      const steps = counted(s, "timeSteps");
      return {
        node: s.node,
        port: s.port || null,
        element: s.element,
        Trial: s.x.map((t) => t - 1),
        ...(passes ? { Pass: passes } : {}),
        ...(steps ? { Time_step: steps } : {}),
        value: s.y,
      };
    }),
  };
  return dump(doc, { lineWidth: 120, flowLevel: 3, noRefs: true });
}

const PY_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * A PsyNeuLink snippet that reads what a chart plots from the nodes' own
 * logs (#615): log the item, run, then `log.nparray_dictionary()`, whose
 * Trial, Pass and Time_step say when each value was logged.
 */
export function pnlSnippet(opts: {
  composition: string;
  call?: string | null;
  items: readonly { node: string; varName?: string; item: string }[];
}): string {
  const comp = PY_NAME.test(opts.composition) ? opts.composition : "comp";
  const ref = (i: { node: string; varName?: string }) =>
    i.varName && PY_NAME.test(i.varName) ? i.varName : `${comp}.nodes[${JSON.stringify(i.node)}]`;
  const seen = new Set<string>();
  const items = opts.items.filter((i) => {
    const k = `${i.node}\u0000${i.item}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const lines = ["# What this chart plots, from PsyNeuLink's own logs.", "# Before the run: log each item at every execution."];
  for (const i of items) lines.push(`${ref(i)}.log.set_log_conditions(${JSON.stringify(i.item)})`);
  lines.push("", opts.call?.trim() || `${comp}.run(inputs=...)`, "");
  lines.push("# Each log by context; the run's is the composition's default one.");
  lines.push("# Its keys: Run, Trial, Pass, Time_step, then each logged item.");
  const nodesSeen = new Set<string>();
  for (const i of items) {
    if (nodesSeen.has(i.node)) continue;
    nodesSeen.add(i.node);
    const v = PY_NAME.test(i.node) ? i.node : "node";
    lines.push(`${v}_log = ${ref(i)}.log.nparray_dictionary()[${comp}.default_execution_id]`);
  }
  return `${lines.join("\n")}\n`;
}

// ---------------------------------------------------------------------------
// C: answers

function flatNumbers(v: unknown): number[] {
  if (Array.isArray(v)) return v.flatMap(flatNumbers);
  return typeof v === "number" && Number.isFinite(v) ? [v] : [];
}

/** A target that is one 1 and the rest 0: its answer is where the 1 is. */
function oneHot(target: readonly number[]): boolean {
  return target.length > 1 && target.filter((t) => t === 1).length === 1 && target.every((t) => t === 0 || t === 1);
}

/**
 * Whether an output got its target (#615 C). A one-hot target (one 1, the
 * rest 0) is got when the output's largest element is in the 1's place;
 * any other target when every element is within 0.5 of it (XOR's 0 and 1).
 * Null when the two have different sizes.
 */
export function gotTarget(output: readonly number[], target: readonly number[]): boolean | null {
  if (output.length === 0 || output.length !== target.length) return null;
  if (oneHot(target)) {
    let best = 0;
    output.forEach((o, i) => {
      if (o > output[best]) best = i;
    });
    return target[best] === 1;
  }
  return output.every((o, i) => Math.abs(o - target[i]) < 0.5);
}

/** One trial's targets, every target node's in order, as one list of numbers. */
export function trialTargets(targets: Record<string, number[][]>, order: readonly string[], trial: number): number[] {
  return order.flatMap((k) => flatNumbers(targets[k]?.[trial]));
}

/**
 * The share of trials whose output got its target, for each epoch that
 * carried its outputs; null where the outputs and targets don't line up.
 */
export function accuracyByEpoch(
  progress: readonly { epoch: number; outputs?: unknown }[],
  targets: Record<string, number[][]>,
  order: readonly string[],
): { epoch: number; accuracy: number | null }[] {
  return progress.map((p) => {
    const outs = Array.isArray(p.outputs) ? p.outputs : null;
    if (!outs || outs.length === 0) return { epoch: p.epoch, accuracy: null };
    let got = 0;
    for (let t = 0; t < outs.length; t++) {
      const ok = gotTarget(flatNumbers(outs[t]), trialTargets(targets, order, t));
      if (ok === null) return { epoch: p.epoch, accuracy: null };
      if (ok) got++;
    }
    return { epoch: p.epoch, accuracy: got / outs.length };
  });
}

/**
 * Outputs against targets (#615 C): for each output element, the trained
 * outputs by trial and the targets beside them. Null when they don't line
 * up (an output without a target, or of another size).
 */
export function outputsAgainstTargets(
  outputs: readonly unknown[],
  targets: Record<string, number[][]>,
  order: readonly string[],
): { output: ChartSeries; target: ChartSeries }[] | null {
  if (outputs.length === 0) return null;
  const outs = outputs.map(flatNumbers);
  const tgts = outs.map((_, t) => trialTargets(targets, order, t));
  const width = outs[0].length;
  if (width === 0 || outs.some((o, t) => o.length !== width || tgts[t].length !== width)) return null;
  const x = outs.map((_, t) => t + 1);
  return Array.from({ length: width }, (_, e) => {
    const suffix = width > 1 ? ` [${e}]` : "";
    const base = { node: "output", port: "", element: String(e), x };
    return {
      output: { ...base, name: `output${suffix}`, hover: `output${suffix}`, y: outs.map((o) => o[e]) },
      target: { ...base, node: "target", name: `target${suffix}`, hover: `target${suffix}`, y: tgts.map((t) => t[e]) },
    };
  });
}

/** A typed trial input as its label's text, or null when it is numbers. */
export function inputLabel(v: unknown): string | null {
  if (typeof v === "string") return v;
  if (Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string")) return v.join(" / ");
  if (Array.isArray(v) && v.length === 1) return inputLabel(v[0]);
  return null;
}

/** Each trial named by its inputs' labels, `color naming · red · green`; null when none has a label. */
export function trialNames(trialInputs: Record<string, unknown[]> | undefined, trials: number): (string | null)[] {
  const inputs = Object.values(trialInputs ?? {});
  return Array.from({ length: trials }, (_, t) => {
    const parts = inputs.map((vals) => inputLabel(vals?.[t])).filter((s): s is string => !!s);
    return parts.length ? parts.join(" · ") : null;
  });
}

interface AnswerRun {
  results: { trial: number; output: unknown; labels?: string[][] }[];
  trialInputs?: Record<string, unknown[]>;
}

/** The outputs that have a PsyNeuLink label on some trial, by their place in the output. */
export function labelledOutputs(run: AnswerRun): number[] {
  const found = new Set<number>();
  for (const r of run.results) (r.labels ?? []).forEach((l, i) => l && l.length > 0 && found.add(i));
  return [...found].sort((a, b) => a - b);
}

/**
 * The inputs an output's answers can be checked against: those typed as
 * labels on every trial, sharing a label with the output (Stroop With
 * Labels' `color_input` and `word_input` against `response`'s red and green).
 */
export function expectedSources(run: AnswerRun, output: number): string[] {
  const said = new Set(run.results.map((r) => outputLabelText(r.labels?.[output])).filter((s): s is string => !!s));
  return Object.entries(run.trialInputs ?? {})
    .filter(([, vals]) => {
      const labels = run.results.map((_, t) => inputLabel(vals?.[t]));
      return labels.every((l) => l !== null) && labels.some((l) => said.has(l!));
    })
    .map(([k]) => k);
}

export interface AnswerRow {
  trial: number;
  name: string | null;
  answer: string | null;
  expected: string | null;
  /** True or false when there is an expected answer and an answer. */
  right: boolean | null;
}

/** An output's answers by trial, against the chosen input's labels when there is one. */
export function answerRows(run: AnswerRun, output: number, expectedFrom: string | null): AnswerRow[] {
  const names = trialNames(run.trialInputs, run.results.length);
  const expected = expectedFrom ? run.trialInputs?.[expectedFrom] : undefined;
  return run.results.map((r, t) => {
    const answer = outputLabelText(r.labels?.[output]);
    const exp = expected ? inputLabel(expected[t]) : null;
    return {
      trial: r.trial + 1,
      name: names[t],
      answer,
      expected: exp,
      right: exp !== null && answer !== null ? answer === exp : null,
    };
  });
}

/** `3 of 4 as expected`, or null with nothing to check against. */
export function answerTally(rows: readonly AnswerRow[]): string | null {
  const checked = rows.filter((r) => r.right !== null);
  if (checked.length === 0) return null;
  return `${checked.filter((r) => r.right).length} of ${checked.length} as expected`;
}
