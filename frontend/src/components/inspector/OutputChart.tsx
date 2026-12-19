/**
 * The chart of a run's outputs (#868), the third panel after a run: each of
 * the model's outputs, element by element, over the trials, with the trial the
 * trace bar is on marked, so it follows the current step as the other two
 * panels do. A switch above it plots every time step instead, with the trials'
 * edges marked.
 */
import { useMemo, useState } from "react";
import Plot from "react-plotly.js";
import { useModelStore } from "@/stores/modelStore";
import { paletteColor } from "@/utils/paletteColor";
import { outputSeries, outputSeriesByTimeStep, traceTrial, type ChartRun } from "@/utils/outputSeries";
import {
  chartFileName,
  chartLayout,
  exportFigure,
  legendEntries,
  outputPortCharts,
  plotTraces,
  seriesCsv,
  type ChartNode,
  type ChartSeries,
} from "@/utils/chartSeries";
import { ChartExportMenu } from "./ChartExportMenu";

type ChartScale = "trials" | "steps";

export function OutputChart({ results, stale = false }: { results: ChartRun; stale?: boolean }) {
  const [scale, setScale] = useState<ChartScale>("trials");
  const traceStep = useModelStore((s) => s.traceStep);
  const boundaries = useModelStore((s) => s.executionTrialBoundaries);
  const traceLength = useModelStore((s) => s.executionTrace.length);
  const stepValues = useModelStore((s) => s.traceStepValues);
  const trialSeries = useMemo(() => outputSeries(results), [results]);
  const stepSeries = useMemo(
    () => outputSeriesByTimeStep(results, traceLength, stepValues),
    [results, traceLength, stepValues],
  );
  const canShowSteps = stepSeries.length > 0;
  const byStep = scale === "steps" && canShowSteps;
  const series = byStep ? stepSeries : trialSeries;
  // #615: each output named by its port and its elements' names, coloured in
  // the chart order, as the Run tab's other charts are. Same order as the
  // series: output by output, element by element.
  const storeNodes = useModelStore((s) => s.nodes);
  const modelLabels = useModelStore((s) => s.modelLabels);
  const filePath = useModelStore((s) => s.filePath);
  const named = useMemo(
    () => outputPortCharts(results, storeNodes.map((n) => (n.data ?? {}) as ChartNode), modelLabels).flatMap((c) => c.series),
    [results, storeNodes, modelLabels],
  );
  const chartSeries: ChartSeries[] = series.map((s, k) => {
    const n = named[k];
    return n
      ? { ...n, x: s.x, y: s.y, colorIndex: undefined, labels: byStep ? undefined : n.labels }
      : { name: s.name, hover: s.name, node: s.name, port: "", element: "0", x: s.x, y: s.y };
  });
  const xWord = byStep ? "Time step" : "Trial";
  const chartTitle = byStep ? "Outputs by time step" : "Outputs by trial";
  // By time step a value holds until it changes: step lines, on screen and in the export.
  const data = plotTraces(chartSeries, xWord).map((d) => (byStep ? { ...d, line: { ...d.line, shape: "hv" } } : d));
  const n = series.reduce((m, s) => Math.max(m, s.x.length ? s.x[s.x.length - 1] : 0), 0);
  const layout = chartLayout({ n, xTitle: xWord, yTitle: "Output", plotHeight: 200, entries: legendEntries(chartSeries) });

  const current = traceTrial(traceStep, boundaries);
  const currentTrialX = current !== null ? results.results[current]?.trial + 1 : undefined;
  const currentStepX = traceStep !== null && traceStep < traceLength ? traceStep + 1 : undefined;
  const currentX = byStep ? currentStepX : currentTrialX;
  const lineColor = paletteColor("--pnv-selection-border");
  const edgeColor = paletteColor("--pnv-border-light");
  // By time step: a faint line where each trial after the first begins,
  // named while there are few enough trials to read.
  const trialEdges = byStep ? boundaries.slice(1).filter((b) => b > 0 && b < traceLength) : [];
  const nameTrials = byStep && boundaries.length > 1 && boundaries.length <= 10;
  const options: Array<{ key: ChartScale; label: string }> = [
    { key: "trials", label: "Trials" },
    { key: "steps", label: "Time steps" },
  ];
  return (
    <div
      data-testid="run-output-chart"
      data-trial={currentTrialX ?? ""}
      data-step={currentStepX ?? ""}
      data-scale={byStep ? "steps" : "trials"}
      data-series={chartSeries.map((s) => s.name).join("|")}
      data-colors={data.map((d) => d.line.color ?? "").join("|")}
      className={stale ? "pnv-out-of-date" : undefined}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          fontSize: "var(--pnv-fs-12)",
          fontWeight: 600,
          color: "var(--pnv-text-body)",
          marginBottom: 6,
          borderBottom: "1px solid var(--pnv-border-faint)",
          paddingBottom: 3,
        }}
      >
        <span>{byStep ? "Outputs by time step" : "Outputs by trial"}</span>
        <div
          data-testid="run-output-chart-scale"
          role="group"
          aria-label="Plot outputs by"
          style={{ marginLeft: "auto", display: "inline-flex", border: "1px solid var(--pnv-border-light)", borderRadius: 4, overflow: "hidden" }}
        >
          {options.map((o, i) => {
            const on = (byStep ? "steps" : "trials") === o.key;
            const disabled = o.key === "steps" && !canShowSteps;
            return (
              <button
                key={o.key}
                data-testid={`run-output-chart-${o.key}`}
                onClick={() => setScale(o.key)}
                disabled={disabled}
                aria-pressed={on}
                data-tip={
                  o.key === "trials"
                    ? "One point per trial"
                    : disabled
                      ? "This run didn't record values at each time step"
                      : "Every time step within each trial, with the trials marked"
                }
                style={{
                  fontSize: "var(--pnv-fs-11)",
                  fontWeight: 400,
                  lineHeight: 1.3,
                  padding: "0 8px",
                  border: "none",
                  borderLeft: i > 0 ? "1px solid var(--pnv-border-faint)" : "none",
                  background: on ? "var(--pnv-primary)" : "var(--pnv-surface)",
                  color: on ? "var(--pnv-on-primary)" : "var(--pnv-text-secondary)",
                  cursor: disabled ? "default" : "pointer",
                  opacity: disabled ? 0.5 : 1,
                }}
              >
                {o.label}
              </button>
            );
          })}
        </div>
        {series.length > 0 && (
          <ChartExportMenu
            what={chartTitle}
            testId="run-output-chart"
            fileName={(ext) => chartFileName(filePath, chartTitle, ext)}
            figure={() => exportFigure(data, layout, chartTitle)}
            csv={() => seriesCsv(chartSeries, byStep ? "time_step" : "trial")}
          />
        )}
      </div>
      {series.length === 0 ? (
        <div style={{ fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-hint)" }}>This run has no numeric outputs to chart.</div>
      ) : (
        <Plot
          data={data}
          layout={{
            ...layout,
            shapes: [
              ...trialEdges.map((b) => ({
                type: "line" as const,
                x0: b + 0.5,
                x1: b + 0.5,
                yref: "paper" as const,
                y0: 0,
                y1: 1,
                line: { color: edgeColor, width: 1 },
              })),
              ...(currentX !== undefined
                ? [{ type: "line" as const, x0: currentX, x1: currentX, yref: "paper" as const, y0: 0, y1: 1, line: { color: lineColor, width: 2, dash: "dot" as const } }]
                : []),
            ],
            annotations: nameTrials
              ? boundaries.map((b, t) => ({
                  x: b + 1,
                  xanchor: "left" as const,
                  y: 1,
                  yref: "paper" as const,
                  yanchor: "top" as const,
                  text: `Trial ${t + 1}`,
                  showarrow: false,
                  font: { color: paletteColor("--pnv-text-hint") },
                }))
              : [],
          }}
          config={{ responsive: true, displayModeBar: false }}
          style={{ width: "100%" }}
        />
      )}
    </div>
  );
}
