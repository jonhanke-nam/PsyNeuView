/**
 * The run charts' series, names, colours, axes and exports (#615).
 *
 * One place builds what every run chart draws, so they agree:
 *
 *  - **every port**: a node with several output ports (Stroop's DDM) charts
 *    each one, named `decision: RESPONSE_TIME`; the Composition Output gets one
 *    chart per output port, not just the first;
 *  - **names**: an element's name from the element-names file
 *    (`.elements.yaml`) or the model's own `element_names`, as the Trajectory
 *    card has; the hover shows both name and place (`evidence_red
 *    (output[0])`) and, where the model has them, the PsyNeuLink label of
 *    that trial's value (`red`);
 *  - **colours**: the five colour-blind-safe chart colours in order, then grey
 *    for the rest, folded into one legend entry. One line style: solid;
 *  - **axis**: trials 1…N exactly, a tick every 1, 5 or 10 by N;
 *  - **export**: the CSV in long format (trial, node, port, element, value),
 *    and the figure for PNG and SVG on white, with a file name from the model
 *    and the chart.
 */

import type { ModelLabels } from "./labels";
import { resolveOutputLabels, resolvePortDisplayName, resolveValueLabel } from "./labels";
import { logSeries } from "./logSeries";
import { outputLabelText } from "./resultLabels";
import { CHART_OTHER, CHART_SERIES, paletteColor } from "./paletteColor";

/** One line on a chart. */
export interface ChartSeries {
  /** The legend's name: the element's name, else its place (`output[1]`). */
  name: string;
  /** The hover's name: `evidence_red (output[0])`, or the place alone. */
  hover: string;
  /** For the CSV. */
  node: string;
  port: string;
  element: string;
  x: number[];
  y: (number | null)[];
  /** The PsyNeuLink label of each point's value, where it has one. */
  labels?: (string | null)[];
  /** The colour's place in the order, when not the series' own place. */
  colorIndex?: number;
  /** PsyNeuLink's Pass and Time_step of each point within its trial (#615, rc5). */
  passes?: number[];
  timeSteps?: number[];
}

/** A port the store knows for a node: its name, size and model-intrinsic element names. */
export interface ChartPort {
  name: string;
  shape?: number[] | null;
  element_names?: string[] | null;
}

/** What a chart needs of a graph node. */
export interface ChartNode {
  label?: string;
  /** PsyNeuLink's roles in the composition (INPUT, OUTPUT, …). */
  roles?: string[];
  varName?: string;
  outputPorts?: ChartPort[];
}

const bare = (name: string) => name.replace(/-\d+$/, "");

/** The graph node a log key or output name stands for: by name, then without PsyNeuLink's `-N`. */
export function findChartNode(nodes: readonly ChartNode[], name: string): ChartNode | undefined {
  const inner = name.includes(": ") ? name.slice(name.lastIndexOf(": ") + 2) : name;
  const named = (keys: Set<string>, loose: boolean) =>
    nodes.find((n) => [n.label, n.varName].some((k) => typeof k === "string" && (keys.has(k) || (loose && keys.has(bare(k))))));
  // An exact name first, so a log keyed `A-2` finds node `A-2`, not `A`.
  return named(new Set([name, inner]), false) ?? named(new Set([name, bare(name), inner, bare(inner)]), true);
}

/**
 * The names of one port's elements, or null where they don't fit its size.
 * The node-level shorthand in the element-names file names the first port
 * only (it names one vector), as in the Inspector's ports (#358).
 */
export function portElementNames(
  modelLabels: ModelLabels | null | undefined,
  nodeKeys: string[],
  ports: ChartPort[] | undefined,
  p: number,
  width: number,
): string[] | null {
  const portName = ports?.[p]?.name ?? `OutputPort-${p}`;
  for (const key of nodeKeys) {
    let names: string[] | null;
    if (p === 0) {
      names = resolveOutputLabels(modelLabels, key, portName, ports);
    } else {
      const own = ports?.[p]?.element_names;
      const node = modelLabels?.[key] ?? modelLabels?.[bare(key)];
      names = own && own.length > 0 ? own : node?.output_ports?.[portName]?.element_names ?? null;
    }
    if (names && names.length === width && names.some((n) => n && n.trim())) return names;
  }
  return null;
}

/** A series' legend name, hover name and CSV element, from its place and name. */
function naming(base: string, width: number, e: number, elementName: string | null | undefined) {
  const place = width > 1 ? `${base}[${e}]` : base;
  const named = elementName && elementName.trim() ? elementName.trim() : null;
  return {
    name: named ?? place,
    hover: named ? `${named} (${place})` : place,
    element: named ?? String(e),
  };
}

function firstLabel(labels: string[] | null | undefined): string | null {
  return outputLabelText(labels) ?? null;
}

interface RunLogs {
  logs: Record<string, { trials: number[]; values: unknown[] }>;
  nodeOutputLabels?: Record<string, string[][][]>;
}

/**
 * Node Values by Trial: one series per element of every port of every logged
 * node, named by port where a node has several (`decision: RESPONSE_TIME`)
 * and by element name where it has them.
 */
export function nodeValueSeries(
  run: RunLogs,
  nodes: readonly ChartNode[],
  modelLabels: ModelLabels | null | undefined,
): ChartSeries[] {
  const out: ChartSeries[] = [];
  for (const [key, log] of Object.entries(run.logs)) {
    const ls = logSeries(log.values);
    if (!ls) continue;
    const clean = bare(key);
    const node = findChartNode(nodes, key);
    const keys = [node?.varName, node?.label, key, clean].filter((k): k is string => !!k);
    const ports = node?.outputPorts;
    const portName = (p: number): string => {
      for (const k of keys) {
        const named = resolveValueLabel(modelLabels, k, p) ?? (ports?.[p] ? resolvePortDisplayName(modelLabels, k, ports[p].name) : null);
        if (named) return named;
      }
      return ports?.[p]?.name ?? `value[${p}]`;
    };
    const labelsByTrial = run.nodeOutputLabels?.[key] ?? run.nodeOutputLabels?.[clean];
    const x = log.trials.map((t) => t + 1);
    ls.places.forEach(({ port, element, width }, k) => {
      const base = ls.ports > 1 ? `${clean}: ${portName(port)}` : clean;
      const names = portElementNames(modelLabels, keys, ports, port, width);
      const nm = naming(base, width, element, names?.[element]);
      out.push({
        ...nm,
        node: clean,
        port: ls.ports > 1 ? portName(port) : ports?.[0]?.name ?? "",
        x,
        y: ls.series[k],
        // A trial's label is of its value at the end of the trial: on the
        // trial's last point only, where a node ran several times in it.
        labels: labelsByTrial
          ? log.trials.map((t, i) => (log.trials[i + 1] === t ? null : firstLabel(labelsByTrial[t]?.[port])))
          : undefined,
      });
    });
  }
  return out;
}

/** A trial's output as its output vectors: one per output port, or a single flat one. */
export function outputVectors(output: unknown): unknown[][] {
  if (!Array.isArray(output)) return [];
  return output.every((v) => Array.isArray(v)) ? (output as unknown[][]) : [output];
}

function numberAt(vector: unknown[] | undefined, e: number): number | null {
  const v = vector?.[e];
  const n = Array.isArray(v) ? v[0] : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

export interface OutputRun {
  results: { trial: number; output: unknown; labels?: string[][] }[];
  outputNames?: string[];
  outputPortNames?: (string | null)[];
}

/** One Composition Output chart: one output port's elements over the trials. */
export interface OutputPortChart {
  title: string;
  series: ChartSeries[];
}

/** A port name that says nothing beyond its node's name. */
const GENERIC_PORT = /^(RESULT|OutputPort-\d+|.*_OutputPort-\d+)$/;

/**
 * The Composition Output: one chart per output port of the composition, all
 * of them (#615; it plotted only the first). Titled by the node and, where it
 * says something, the port (`decision: RESPONSE_TIME`). Within a chart each
 * element takes the next colour; a chart of a single number takes its port's
 * place in the order instead, so two one-number outputs never share a colour.
 */
export function outputPortCharts(
  run: OutputRun,
  nodes: readonly ChartNode[],
  modelLabels: ModelLabels | null | undefined,
): OutputPortChart[] {
  const shape: number[] = [];
  for (const r of run.results) outputVectors(r.output).forEach((v, i) => (shape[i] = Math.max(shape[i] ?? 0, v.length)));
  const names = run.outputNames ?? [];
  const x = run.results.map((r) => r.trial + 1);
  return shape.map((width, i) => {
    const nodeName = bare(names[i] ?? `output ${i + 1}`);
    const portName = run.outputPortNames?.[i] ?? null;
    const shared = names.filter((n) => n === names[i]).length > 1;
    const title = portName && (shared || !GENERIC_PORT.test(portName)) ? `${nodeName}: ${portName}` : nodeName;
    const node = findChartNode(nodes, nodeName);
    const ports = node?.outputPorts;
    const p = Math.max(0, ports?.findIndex((pt) => pt.name === portName) ?? 0);
    const inner = nodeName.includes(": ") ? nodeName.slice(nodeName.lastIndexOf(": ") + 2) : nodeName;
    const keys = [node?.varName, node?.label, inner].filter((k): k is string => !!k);
    const elementNames = portElementNames(modelLabels, keys, ports, p, width);
    const series = Array.from({ length: width }, (_, e) => ({
      ...naming(title, width, e, elementNames?.[e]),
      node: nodeName,
      port: portName ?? "",
      x,
      y: run.results.map((r) => numberAt(outputVectors(r.output)[i], e)),
      labels: run.results.some((r) => r.labels) ? run.results.map((r) => firstLabel(r.labels?.[i])) : undefined,
      colorIndex: width === 1 ? i : e,
    }));
    return { title, series };
  });
}

/** The colour token of the series at `i` in the order: one of the five, then grey. */
export function seriesColorToken(i: number): `--pnv-${string}` {
  return i < CHART_SERIES.length ? CHART_SERIES[i] : CHART_OTHER;
}

function formatValue(v: number): string {
  if (v === 0) return "0";
  const a = Math.abs(v);
  return a >= 1e4 || a < 1e-3 ? v.toExponential(3) : String(Math.round(v * 1e4) / 1e4);
}

/**
 * When within its trial a point was logged, in PsyNeuLink's words (", Pass 2,
 * Timestep 1"), for a node that ran more than once in that trial; else "".
 */
export function withinTrial(s: ChartSeries, k: number): string {
  if (!s.passes && !s.timeSteps) return "";
  const t = s.x[k];
  if (s.x[k - 1] !== t && s.x[k + 1] !== t) return "";
  const parts = [
    s.passes?.[k] !== undefined ? `Pass ${s.passes[k]}` : null,
    s.timeSteps?.[k] !== undefined ? `Timestep ${s.timeSteps[k]}` : null,
  ].filter(Boolean);
  return parts.length ? `, ${parts.join(", ")}` : "";
}

/**
 * The Plotly traces for some series: the first five in the chart colours, the
 * rest thin and grey under one legend entry ("12 more"), which hides and shows
 * them together. The hover names the series, its point and its label.
 */
export function plotTraces(series: readonly ChartSeries[], xWord = "Trial"): any[] {
  const others = series.filter((s, i) => (s.colorIndex ?? i) >= CHART_SERIES.length).length;
  let firstOther = true;
  return series.map((s, i) => {
    const place = s.colorIndex ?? i;
    const grey = place >= CHART_SERIES.length;
    const showOther = grey && firstOther;
    if (grey) firstOther = false;
    const many = s.x.length > 60;
    return {
      x: s.x,
      y: s.y,
      type: "scatter",
      mode: many ? "lines" : "lines+markers",
      name: grey ? `${others} more` : s.name,
      ...(grey ? { legendgroup: "other", showlegend: showOther } : {}),
      line: { color: paletteColor(seriesColorToken(place)), width: grey ? 1 : 2 },
      marker: { size: grey ? 3 : 5 },
      cliponaxis: false,
      customdata: s.y.map((y, k) => {
        const label = s.labels?.[k];
        return `${s.hover}<br>${xWord} ${s.x[k]}${withinTrial(s, k)}: ${y === null ? "no value" : formatValue(y)}${label ? `<br>PsyNeuLink label: ${label}` : ""}`;
      }),
      hovertemplate: "%{customdata}<extra></extra>",
    };
  });
}

/** The tick spacing for an axis of N trials (or epochs, or time steps): 1, 5 or 10, then round steps. */
export function indexTickStep(n: number): number {
  if (n <= 12) return 1;
  if (n <= 60) return 5;
  if (n <= 150) return 10;
  const raw = n / 10;
  const pow = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= raw) return m * pow;
  return 10 * pow;
}

/** The x-axis of a chart over 1…N: exactly that range, whole-number ticks, never rotated. */
export function indexAxis(n: number, title: string): Record<string, unknown> {
  const dtick = indexTickStep(n);
  return {
    title: { text: title, standoff: 6 },
    range: n <= 1 ? [0.5, 1.5] : [1, n],
    autorange: false,
    tickmode: "linear",
    tick0: dtick === 1 ? 1 : 0,
    dtick,
    tickangle: 0,
    zeroline: false,
  };
}

/** How many entries a chart's legend has: the coloured series, and one for the grey ones. */
export function legendEntries(series: readonly ChartSeries[]): number {
  const places = series.map((s, i) => s.colorIndex ?? i);
  return places.filter((p) => p < CHART_SERIES.length).length + (places.some((p) => p >= CHART_SERIES.length) ? 1 : 0);
}

/**
 * The layout every run chart shares: the legend above the plot (so it never
 * sits on the "Trial" title below it), and the chart tall enough for the
 * legend's rows, so it is never cut off or scrolled. With at most six entries
 * (five colours and "N more") it is two or three rows.
 */
export function chartLayout(opts: {
  n: number;
  xTitle: string;
  yTitle: string;
  plotHeight?: number;
  entries: number;
}): Record<string, any> {
  const legendRows = opts.entries <= 1 ? 0 : Math.ceil(opts.entries / 2);
  const top = 8 + legendRows * 20;
  const plot = opts.plotHeight ?? 200;
  return {
    height: plot + top + 44,
    margin: { l: 55, r: 16, t: top, b: 44 },
    xaxis: indexAxis(opts.n, opts.xTitle),
    yaxis: { title: { text: opts.yTitle }, automargin: true },
    showlegend: opts.entries > 1,
    legend: { orientation: "h", x: 0, xanchor: "left", y: 1, yanchor: "bottom" },
    hovermode: "closest",
    font: { size: 11 },
  };
}

/**
 * The figure as it is exported (#615): white paper, dark text, a title, a
 * fixed size; no app colours or chrome. Plotly writes the SVG's text as text,
 * so it stays editable.
 */
export function exportFigure(data: any[], layout: Record<string, any>, title: string) {
  const text = paletteColor("--pnv-chart-export-text");
  const grid = paletteColor("--pnv-chart-export-grid");
  const bg = paletteColor("--pnv-chart-export-bg");
  const axis = (a: Record<string, any> | undefined) => ({ ...(a ?? {}), gridcolor: grid, linecolor: text, color: text });
  const height = Math.max(360, (layout.height ?? 300) + 60);
  return {
    data,
    layout: {
      ...layout,
      width: 900,
      height,
      title: { text: title, x: 0, xanchor: "left", font: { size: 15, color: text } },
      margin: { ...(layout.margin ?? {}), t: (layout.margin?.t ?? 20) + 40, l: 70, r: 30 },
      paper_bgcolor: bg,
      plot_bgcolor: bg,
      font: { ...(layout.font ?? {}), size: 13, color: text },
      xaxis: axis(layout.xaxis),
      yaxis: axis(layout.yaxis),
    },
  };
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** The series as CSV in long format: one row per point, `trial,node,port,element,value`. */
export function seriesCsv(series: readonly ChartSeries[], xWord = "trial"): string {
  const lines = [[xWord, "node", "port", "element", "value"].join(",")];
  for (const s of series) {
    s.x.forEach((x, k) => {
      const y = s.y[k];
      if (y === null || y === undefined) return;
      lines.push([x, s.node, s.port, s.element, y].map(csvCell).join(","));
    });
  }
  return `${lines.join("\n")}\n`;
}

/** A chart's export file name: `<model>.<chart>.<ext>`, e.g. `stroop.composition-output-decision-response_time.png`. */
export function chartFileName(modelPath: string | null | undefined, chart: string, ext: string): string {
  const model = (modelPath ?? "").split("/").pop()?.replace(/\.py$/, "") || "model";
  const slug =
    chart
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, "-")
      .replace(/^-+|-+$/g, "") || "chart";
  return `${model}.${slug}.${ext}`;
}

/** The Learn chart's points as CSV: `epoch,metric,value`, one row per epoch. */
export function epochCsv(progress: readonly { epoch: number; loss: number | null }[], metric: string): string {
  const lines = ["epoch,metric,value"];
  for (const p of progress) {
    if (p.loss === null || p.loss === undefined) continue;
    lines.push([p.epoch, metric, p.loss].map(csvCell).join(","));
  }
  return `${lines.join("\n")}\n`;
}
