/** The series the Execution tab's outputs chart draws (#868). */

import type { StepNodeValues } from "./traceValues";

export interface ChartRun {
  results: { trial: number; output: unknown }[];
  outputNames?: string[];
}

export interface OutputSeries {
  name: string;
  x: number[];
  y: (number | null)[];
}

/** A single flat vector, or one vector per output port. */
function vectors(output: unknown): unknown[][] {
  if (!Array.isArray(output)) return [];
  return output.every((v) => Array.isArray(v)) ? (output as unknown[][]) : [output];
}

function numberAt(vector: unknown[] | undefined, e: number): number | null {
  const v = vector?.[e];
  const n = Array.isArray(v) ? v[0] : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

/** How many elements each output vector has, over the run. */
function outputShape(run: ChartRun): number[] {
  const shape: number[] = [];
  for (const r of run.results) {
    vectors(r.output).forEach((v, i) => {
      shape[i] = Math.max(shape[i] ?? 0, v.length);
    });
  }
  return shape;
}

function seriesName(run: ChartRun, i: number, width: number, e: number): string {
  const base = (run.outputNames?.[i] ?? `output ${i + 1}`).replace(/-\d+$/, "");
  return width > 1 ? `${base} [${e}]` : base;
}

/** One series per element of each output vector, over the trials (1-based on the chart). */
export function outputSeries(run: ChartRun): OutputSeries[] {
  const x = run.results.map((r) => r.trial + 1);
  const out: OutputSeries[] = [];
  outputShape(run).forEach((width, i) => {
    for (let e = 0; e < width; e++) {
      out.push({
        name: seriesName(run, i, width, e),
        x,
        y: run.results.map((r) => numberAt(vectors(r.output)[i], e)),
      });
    }
  });
  return out;
}

/**
 * The same series over every time step of the run (1-based on the chart),
 * from the values the run recorded at each step. An output keeps its last
 * value at the steps its node doesn't run; before its node first runs it has
 * none. Empty when the run recorded no values by time step.
 */
export function outputSeriesByTimeStep(run: ChartRun, steps: number, stepValues: StepNodeValues): OutputSeries[] {
  if (steps === 0 || stepValues.size === 0) return [];
  const labels = run.outputNames ?? [];
  // The node each output vector comes from, by the names a step's values use
  // ("Inner: NODE" names a node inside a nested model), and which of that
  // node's vectors it is.
  const candidates = (label: string) => {
    const bare = label.replace(/-\d+$/, "");
    const inner = label.includes(": ") ? label.slice(label.lastIndexOf(": ") + 2) : label;
    return [label, bare, inner];
  };
  const x = Array.from({ length: steps }, (_, s) => s + 1);
  const out: OutputSeries[] = [];
  outputShape(run).forEach((width, i) => {
    const label = labels[i] ?? "";
    const k = labels.slice(0, i).filter((l) => l === label).length;
    const names = candidates(label);
    const perStep: (unknown[] | undefined)[] = [];
    let last: unknown[] | undefined;
    for (let s = 0; s < steps; s++) {
      const byNode = stepValues.get(s);
      const name = byNode && names.find((n) => n in byNode);
      if (byNode && name) last = vectors(byNode[name].value)[k];
      perStep.push(last);
    }
    for (let e = 0; e < width; e++) {
      out.push({ name: seriesName(run, i, width, e), x, y: perStep.map((v) => numberAt(v, e)) });
    }
  });
  // Nothing found for any output: say so rather than draw empty lines.
  return out.some((s) => s.y.some((v) => v !== null)) ? out : [];
}

/** The trial (0-based) the trace bar is on, or null. */
export function traceTrial(traceStep: number | null, boundaries: number[]): number | null {
  if (traceStep === null || boundaries.length === 0) return null;
  let t = 0;
  for (let i = 0; i < boundaries.length; i++) {
    if (boundaries[i] <= traceStep) t = i;
    else break;
  }
  return t;
}
