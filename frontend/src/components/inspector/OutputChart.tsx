/**
 * The chart of a run's outputs (#868), the third panel after a run: each of
 * the model's outputs, element by element, over the trials, with the trial the
 * trace bar is on marked, so it follows the current step as the other two
 * panels do.
 */
import { useMemo } from "react";
import Plot from "react-plotly.js";
import { useModelStore } from "@/stores/modelStore";
import { CHART_SERIES, paletteColor } from "@/utils/paletteColor";
import { outputSeries, traceTrial, type ChartRun } from "@/utils/outputSeries";

export function OutputChart({ results, stale = false }: { results: ChartRun; stale?: boolean }) {
  const series = useMemo(() => outputSeries(results), [results]);
  const traceStep = useModelStore((s) => s.traceStep);
  const boundaries = useModelStore((s) => s.executionTrialBoundaries);
  const current = traceTrial(traceStep, boundaries);
  const currentX = current !== null ? results.results[current]?.trial + 1 : undefined;
  const lineColor = paletteColor("--pnv-selection-border");
  return (
    <div data-testid="run-output-chart" data-trial={currentX ?? ""} className={stale ? "pnv-out-of-date" : undefined}>
      <div
        style={{
          fontSize: "var(--pnv-fs-12)",
          fontWeight: 600,
          color: "var(--pnv-text-body)",
          marginBottom: 6,
          borderBottom: "1px solid var(--pnv-border-faint)",
          paddingBottom: 3,
        }}
      >
        Outputs by trial
      </div>
      {series.length === 0 ? (
        <div style={{ fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-hint)" }}>This run has no numeric outputs to chart.</div>
      ) : (
        <Plot
          data={series.map((s, i) => ({
            x: s.x,
            y: s.y,
            type: "scatter",
            mode: s.x.length > 60 ? "lines" : "lines+markers",
            name: s.name,
            line: { color: paletteColor(CHART_SERIES[i % CHART_SERIES.length]), width: 2 },
            marker: { size: 5 },
          }))}
          layout={{
            height: 260,
            margin: { l: 50, r: 16, t: 10, b: 40 },
            xaxis: { title: { text: "Trial" }, dtick: series[0].x.length <= 20 ? 1 : undefined },
            yaxis: { title: { text: "Output" } },
            legend: { orientation: "h", y: -0.3 },
            font: { size: 11 },
            shapes:
              currentX !== undefined
                ? [{ type: "line", x0: currentX, x1: currentX, yref: "paper", y0: 0, y1: 1, line: { color: lineColor, width: 2, dash: "dot" } }]
                : [],
          }}
          config={{ responsive: true, displayModeBar: false }}
          style={{ width: "100%" }}
        />
      )}
    </div>
  );
}
