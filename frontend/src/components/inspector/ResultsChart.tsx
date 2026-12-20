/**
 * The Run tab's trial-by-trial line charts (#615): every logged node's value
 * by trial, and the Composition Output, one chart per output port.
 *
 * What they draw, and how, is utils/chartSeries.ts: every port of a node
 * (Stroop's decision gives DECISION_VARIABLE and RESPONSE_TIME), element names
 * and PsyNeuLink labels, the colour-blind-safe chart colours then grey, trials
 * 1…N, and an Export ▾ menu on each chart.
 */

import { useMemo } from "react";
import { useModelStore } from "@/stores/modelStore";
import { nodeValueSeries, outputPortCharts, type ChartNode } from "@/utils/chartSeries";
import { RunChartPlot } from "./RunChartPlot";

interface NodeLog {
  trials: number[];
  values: unknown[]; // per trial: a value, one row per port, or null
}

interface RunResults {
  results: { trial: number; output: unknown; labels?: string[][] }[];
  outputNames?: string[]; // one name per output vector (#632)
  outputPortNames?: (string | null)[]; // and the port it comes from (#615)
  nodeOutputLabels?: Record<string, string[][][]>;
  logs: Record<string, NodeLog>;
  numTrials: number;
}

export function ResultsChart({ results }: { results: RunResults }) {
  const storeNodes = useModelStore((s) => s.nodes);
  const modelLabels = useModelStore((s) => s.modelLabels);
  const nodes = useMemo(() => storeNodes.map((n) => (n.data ?? {}) as ChartNode), [storeNodes]);
  const nodeSeries = useMemo(() => nodeValueSeries(results, nodes, modelLabels), [results, nodes, modelLabels]);
  const outputCharts = useMemo(() => outputPortCharts(results, nodes, modelLabels), [results, nodes, modelLabels]);

  return (
    <div data-testid="results-charts">
      <RunChartPlot title="Node Values by Trial" series={nodeSeries} yTitle="Value" testId="node-values-chart" plotHeight={220} />

      <div style={{ marginTop: 12 }} data-testid="composition-output-charts">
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
            />
          </div>
        ))}
      </div>
    </div>
  );
}
