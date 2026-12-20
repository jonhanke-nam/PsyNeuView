/**
 * Answers by trial (#615 C, in Run): for each output that has PsyNeuLink
 * labels, its values by trial as dots, each trial named by its inputs'
 * labels (`color naming · red · green`) and topped by the output's label,
 * the answer. Pick an input whose labels are the expected answers and each
 * answer gets a ✓ or ✗, with the count. Shown only when an output has labels.
 */

import { useMemo, useState } from "react";
import Plot from "react-plotly.js";
import { useModelStore } from "@/stores/modelStore";
import {
  chartFileName,
  chartLayout,
  exportFigure,
  legendEntries,
  outputPortCharts,
  plotTraces,
  seriesCsv,
  type ChartNode,
  type OutputRun,
} from "@/utils/chartSeries";
import { paletteColor } from "@/utils/paletteColor";
import { answerRows, answerTally, expectedSources, labelledOutputs, plotYaml } from "@/utils/runPlots";
import { ChartExportMenu } from "./ChartExportMenu";
import { CHART_TITLE_STYLE } from "./RunChartPlot";
import { useRunContext } from "./NodePlots";

type AnswerRun = OutputRun & { trialInputs?: Record<string, unknown[]>; pnlCall?: string; compositionName?: string };

export function AnswersCharts({ results }: { results: AnswerRun }) {
  const outputs = useMemo(() => labelledOutputs(results), [results]);
  if (outputs.length === 0) return null;
  return (
    <div data-testid="answers-charts" style={{ marginTop: 12 }}>
      {outputs.map((i) => (
        <AnswersChart key={i} results={results} output={i} />
      ))}
    </div>
  );
}

function AnswersChart({ results, output }: { results: AnswerRun; output: number }) {
  const storeNodes = useModelStore((s) => s.nodes);
  const modelLabels = useModelStore((s) => s.modelLabels);
  const filePath = useModelStore((s) => s.filePath);
  const context = useRunContext(results);
  const chart = useMemo(
    () => outputPortCharts(results, storeNodes.map((n) => (n.data ?? {}) as ChartNode), modelLabels)[output],
    [results, storeNodes, modelLabels, output],
  );
  const sources = useMemo(() => expectedSources(results, output), [results, output]);
  const [from, setFrom] = useState<string | null>(null);
  const expectedFrom = from && sources.includes(from) ? from : null;
  const rows = answerRows(results, output, expectedFrom);
  const tally = answerTally(rows);
  if (!chart) return null;

  const title = `Answers by trial · ${chart.title}`;
  const series = chart.series.map((s, k) => ({ ...s, colorIndex: k }));
  const data = plotTraces(series).map((d) => ({ ...d, mode: "markers", marker: { ...d.marker, size: 9 } }));
  const n = rows.length;
  const base = chartLayout({ n, xTitle: "Trial", yTitle: "Output", plotHeight: 160, entries: legendEntries(series) });
  const named = n <= 12 && rows.some((r) => r.name);
  const good = paletteColor("--pnv-success");
  const bad = paletteColor("--pnv-danger");
  const text = paletteColor("--pnv-text-body");
  const layout = {
    ...base,
    margin: { ...base.margin, t: base.margin.t + 22, b: named ? 70 : base.margin.b },
    height: base.height + 22 + (named ? 26 : 0),
    xaxis: {
      ...base.xaxis,
      range: [0.5, Math.max(1, n) + 0.5],
      ...(named
        ? { tickmode: "array", tickvals: rows.map((r) => r.trial), ticktext: rows.map((r) => `${r.trial}<br>${r.name ?? ""}`) }
        : {}),
    },
    annotations: rows
      .filter((r) => r.answer)
      .map((r) => ({
        x: r.trial,
        y: 1,
        yref: "paper" as const,
        yanchor: "bottom" as const,
        showarrow: false,
        text: `${r.answer}${r.right === true ? " ✓" : r.right === false ? " ✗" : ""}`,
        font: { color: r.right === true ? good : r.right === false ? bad : text },
      })),
  };

  return (
    <div
      data-testid={`answers-chart-${output}`}
      data-answers={rows.map((r) => `${r.answer ?? ""}${r.right === true ? "✓" : r.right === false ? "✗" : ""}`).join("|")}
      style={{ marginBottom: 10 }}
    >
      <div style={CHART_TITLE_STYLE}>
        <span>{title}</span>
        {sources.length > 0 && (
          <label style={{ marginLeft: "auto", fontWeight: 400, fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-secondary)" }}>
            Expected answer:{" "}
            <select
              data-testid={`answers-chart-${output}-expected`}
              value={expectedFrom ?? ""}
              onChange={(e) => setFrom(e.target.value || null)}
              data-tip="The input whose labels are the answers expected on each trial"
              style={{ fontSize: "var(--pnv-fs-11)" }}
            >
              <option value="">none</option>
              {sources.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        )}
        <ChartExportMenu
          what={title}
          testId={`answers-chart-${output}`}
          fileName={(ext) => chartFileName(filePath, title, ext)}
          figure={() => exportFigure(data, layout, title)}
          csv={() => seriesCsv(series)}
          yaml={() => plotYaml({ chart: title, model: context.model, psyneulink: context.psyneulink, call: context.call, series })}
        />
      </div>
      {tally && (
        <div data-testid={`answers-chart-${output}-tally`} style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-secondary)" }}>
          {tally}
        </div>
      )}
      <Plot data={data} layout={layout} config={{ responsive: true, displayModeBar: false }} style={{ width: "100%" }} />
    </div>
  );
}
