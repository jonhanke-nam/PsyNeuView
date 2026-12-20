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
}: {
  title: string;
  series: ChartSeries[];
  yTitle: string;
  testId: string;
  plotHeight?: number;
  /** The title as drawn, when not the plain title (a smaller chart's heading). */
  heading?: ReactNode;
}) {
  const filePath = useModelStore((s) => s.filePath);
  const n = useMemo(() => series.reduce((m, s) => Math.max(m, ...s.x), 0), [series]);
  const data = useMemo(() => plotTraces(series), [series]);
  const layout = useMemo(
    () => chartLayout({ n, xTitle: "Trial", yTitle, plotHeight, entries: legendEntries(series) }),
    [n, yTitle, plotHeight, series],
  );
  return (
    <div
      data-testid={testId}
      data-series={series.map((s) => s.name).join("|")}
      data-colors={data.map((d) => d.line.color ?? "").join("|")}
    >
      <div style={CHART_TITLE_STYLE}>
        {heading ?? <span>{title}</span>}
        <ChartExportMenu
          what={title}
          testId={testId}
          fileName={(ext) => chartFileName(filePath, title, ext)}
          figure={() => exportFigure(data, layout, title)}
          csv={() => seriesCsv(series)}
        />
      </div>
      <Plot data={data} layout={layout} config={{ responsive: true, displayModeBar: false }} style={{ width: "100%" }} />
    </div>
  );
}
