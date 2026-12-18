/** The series the Execution tab's outputs chart draws (#868). */

export interface ChartRun {
  results: { trial: number; output: unknown }[];
  outputNames?: string[];
}

export interface OutputSeries {
  name: string;
  x: number[];
  y: (number | null)[];
}

/** One series per element of each output vector, over the trials (1-based on the chart). */
export function outputSeries(run: ChartRun): OutputSeries[] {
  const vectors = (output: unknown): unknown[][] => {
    if (!Array.isArray(output)) return [];
    // A single flat vector, or one vector per output port.
    return output.every((v) => Array.isArray(v)) ? (output as unknown[][]) : [output];
  };
  const shape: number[] = [];
  for (const r of run.results) {
    vectors(r.output).forEach((v, i) => {
      shape[i] = Math.max(shape[i] ?? 0, v.length);
    });
  }
  const x = run.results.map((r) => r.trial + 1);
  const out: OutputSeries[] = [];
  shape.forEach((width, i) => {
    const base = (run.outputNames?.[i] ?? `output ${i + 1}`).replace(/-\d+$/, "");
    for (let e = 0; e < width; e++) {
      out.push({
        name: width > 1 ? `${base} [${e}]` : base,
        x,
        y: run.results.map((r) => {
          const v = vectors(r.output)[i]?.[e];
          const n = Array.isArray(v) ? v[0] : v;
          return typeof n === "number" && Number.isFinite(n) ? n : null;
        }),
      });
    }
  });
  return out;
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
