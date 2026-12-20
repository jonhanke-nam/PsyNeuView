/**
 * One run chart (#615): a title, an Export ▾ menu, and the Plotly chart of
 * some series, drawn the way every run chart is (utils/chartSeries.ts): the
 * chart colours then grey, the legend above the plot, trials 1…N.
 */

import { useMemo, type ReactNode } from "react";
import Plot from "react-plotly.js";
import { useModelStore } from "@/stores/modelStore";
import {
  chartFileName,
  chartLayout,
  exportFigure,
  legendEntries,
  plotTraces,
  seriesCsv,
  type ChartSeries,
} from "@/utils/chartSeries";
import { heatmapPlotHeight, heatmapTrace } from "@/utils/runPlots";
import { ChartExportMenu } from "./ChartExportMenu";

export const CHART_TITLE_STYLE = {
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
} as const;

export function RunChartPlot({
  title,
  series,
  yTitle,
  testId,
  plotHeight,
  heading,
  view = "lines",
  yaml,
  snippet,
  tools,
}: {
  title: string;
  series: ChartSeries[];
  yTitle: string;
  testId: string;
  plotHeight?: number;
  /** The title as drawn, when not the plain title (a smaller chart's heading). */
  heading?: ReactNode;
  /** Lines, or (#615 B) a trial × element heatmap. */
  view?: "lines" | "heatmap";
  /** YAML and PsyNeuLink-code exports, where the chart offers them (#615, rc5). */
  yaml?: () => string;
  snippet?: () => string;
  /** Controls beside the title, before Export. */
  tools?: ReactNode;
}) {
  const filePath = useModelStore((s) => s.filePath);
  const n = useMemo(() => series.reduce((m, s) => Math.max(m, ...s.x), 0), [series]);
  const heat = view === "heatmap";
  const data = useMemo(() => (heat ? [heatmapTrace(series)] : plotTraces(series)), [series, heat]);
  const layout = useMemo(() => {
    if (!heat) return chartLayout({ n, xTitle: "Trial", yTitle, plotHeight, entries: legendEntries(series) });
    const base = chartLayout({ n, xTitle: "Trial", yTitle: "", plotHeight: heatmapPlotHeight(series.length), entries: 0 });
    // Element 0 on top, each row named; the trials' range takes half a cell each side.
    return {
      ...base,
      xaxis: { ...base.xaxis, range: [0.5, Math.max(1, n) + 0.5] },
      yaxis: { type: "category", autorange: "reversed", automargin: true, showgrid: false },
    };
  }, [n, yTitle, plotHeight, series, heat]);
  return (
    <div
      data-testid={testId}
      data-series={series.map((s) => s.name).join("|")}
      data-colors={data.map((d) => d.line?.color ?? "").join("|")}
      data-view={view}
    >
      <div style={CHART_TITLE_STYLE}>
        {heading ?? <span>{title}</span>}
        {tools && <span style={{ marginLeft: "auto", display: "inline-flex", gap: 6, alignItems: "center", fontWeight: 400 }}>{tools}</span>}
        <ChartExportMenu
          what={title}
          testId={testId}
          fileName={(ext) => chartFileName(filePath, title, ext)}
          figure={() => exportFigure(data, layout, title)}
          csv={() => seriesCsv(series)}
          yaml={yaml}
          snippet={snippet}
        />
      </div>
      <Plot data={data} layout={layout} config={{ responsive: true, displayModeBar: false }} style={{ width: "100%" }} />
    </div>
  );
}
