/**
 * The Run tab's trial-by-trial charts (#615): the Composition Output, one
 * chart per output port; answers by trial where outputs have labels (C); the
 * nodes the user picks, each on its own scale, as lines or a heatmap (A, B);
 * and every logged node's value on one chart.
 *
 * What they draw, and how, is utils/chartSeries.ts: every port of a node
 * (Stroop's decision gives DECISION_VARIABLE and RESPONSE_TIME), element names
 * and PsyNeuLink labels, the colour-blind-safe chart colours then grey, trials
 * 1…N, and an Export ▾ menu on each chart.
 */

import { useMemo } from "react";
import { useModelStore } from "@/stores/modelStore";
import { findChartNode, nodeValueSeries, outputPortCharts, type ChartNode } from "@/utils/chartSeries";
import { plotYaml, pnlSnippet, type PlotLog } from "@/utils/runPlots";
import { AnswersCharts } from "./AnswersChart";
import { NodePlots, useRunContext } from "./NodePlots";
import { RunChartPlot } from "./RunChartPlot";


interface RunResults {
  results: { trial: number; output: unknown; labels?: string[][] }[];
  outputNames?: string[]; // one name per output vector (#632)
  outputPortNames?: (string | null)[]; // and the port it comes from (#615)
  nodeOutputLabels?: Record<string, string[][][]>;
  logs: Record<string, PlotLog>;
  numTrials: number;
  trialInputs?: Record<string, unknown[]>;
  pnlCall?: string;
  compositionName?: string;
  chosenComposition?: string | null;
}

export function ResultsChart({ results }: { results: RunResults }) {
  const storeNodes = useModelStore((s) => s.nodes);
  const modelLabels = useModelStore((s) => s.modelLabels);
  const nodes = useMemo(() => storeNodes.map((n) => (n.data ?? {}) as ChartNode), [storeNodes]);
  const nodeSeries = useMemo(() => nodeValueSeries(results, nodes, modelLabels), [results, nodes, modelLabels]);
  const outputCharts = useMemo(() => outputPortCharts(results, nodes, modelLabels), [results, nodes, modelLabels]);
  const context = useRunContext(results);
  const yaml = (chart: string, series: typeof nodeSeries) => () =>
    plotYaml({ chart, model: context.model, psyneulink: context.psyneulink, call: context.call, series });
  const snippetFor = (series: typeof nodeSeries) => () =>
    pnlSnippet({
      composition: context.composition,
      call: context.call,
      items: series.map((s) => ({ node: s.node, varName: findChartNode(nodes, s.node)?.varName, item: "value" })),
    });

  return (
    <div data-testid="results-charts">
      <div data-testid="composition-output-charts">
        <div
          style={{
            fontSize: "var(--pnv-fs-12)",
            fontWeight: 600,
            color: "var(--pnv-text-body)",
            marginBottom: 6,
          }}
        >
          Composition Output
        </div>
        {outputCharts.map((chart, i) => (
          <div key={i} style={{ marginBottom: 8 }}>
            <RunChartPlot
              title={`Composition Output · ${chart.title}`}
              heading={<span style={{ fontWeight: 500 }}>{chart.title}</span>}
              series={chart.series}
              yTitle="Output"
              testId={`composition-output-chart-${i}`}
              plotHeight={150}
              yaml={yaml(`Composition Output · ${chart.title}`, chart.series)}
            />
          </div>
        ))}
      </div>

      {/* #615 C: an output's PsyNeuLink labels by trial, against expected answers. */}
      <AnswersCharts results={results} />

      {/* #615 A and B: the nodes the user picks, each on its own scale. */}
      <NodePlots results={results} />

      <div style={{ marginTop: 12 }}>
        <RunChartPlot
          title="Node Values by Trial"
          series={nodeSeries}
          yTitle="Value"
          testId="node-values-chart"
          plotHeight={220}
          yaml={yaml("Node Values by Trial", nodeSeries)}
          snippet={snippetFor(nodeSeries)}
        />
      </div>
    </div>
  );
}
