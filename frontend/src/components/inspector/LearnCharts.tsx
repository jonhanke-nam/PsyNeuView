/**
 * Learn's answers (#615 C), below the metric by epoch: the accuracy by epoch
 * as its own chart (never a second y-axis on the error's), and the trained
 * outputs against their targets, trial by trial. A curve that flattens can
 * then be told apart from a network that solved the task: XOR stuck at 0.5
 * has a low error and 50% accuracy, its outputs all near 0.5.
 *
 * Both come from the outputs each epoch's progress carries (small trainings
 * only; see EPOCH_OUTPUTS_LIMIT in the backend) and the targets submitted.
 * Also the store of recent trainings, so the metric chart can draw the last
 * few beside this one.
 */

import { create } from "zustand";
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
import { paletteColor } from "@/utils/paletteColor";
import { accuracyByEpoch, outputsAgainstTargets } from "@/utils/runPlots";
import { ChartExportMenu } from "./ChartExportMenu";
import { CHART_TITLE_STYLE } from "./RunChartPlot";

/** One finished training, to draw beside the next ones. */
export interface PastTraining {
  id: string;
  label: string;
  points: { epoch: number; loss: number | null }[];
}

/** How many earlier trainings the metric chart keeps beside the current one. */
export const KEEP_TRAININGS = 3;

interface LearnHistory {
  byFile: Record<string, PastTraining[]>;
  add: (file: string, t: PastTraining) => void;
  clear: (file: string) => void;
}

/** The recent trainings of each model, newest first (for this session only). */
export const useLearnHistory = create<LearnHistory>((set) => ({
  byFile: {},
  add: (file, t) =>
    set((s) => {
      const kept = (s.byFile[file] ?? []).filter((p) => p.id !== t.id);
      return { byFile: { ...s.byFile, [file]: [t, ...kept].slice(0, KEEP_TRAININGS + 1) } };
    }),
  clear: (file) => set((s) => ({ byFile: { ...s.byFile, [file]: [] } })),
}));

/** A training's name in the legend: `rate 2 · 600 epochs`. */
export function trainingLabel(rate: number | string | null | undefined, epochs: number): string {
  const r = rate === null || rate === undefined || rate === "" ? "model's rate" : `rate ${rate}`;
  return `${r} · ${epochs} epoch${epochs === 1 ? "" : "s"}`;
}

const NOTE = { fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-hint)", marginBottom: 4 } as const;

export function LearnCharts({
  progress,
  targets,
  finalOutputs,
}: {
  progress: { epoch: number; outputs?: unknown }[];
  targets: Record<string, number[][]>;
  /** The outputs after the last epoch, one entry per trial. */
  finalOutputs: unknown[] | null;
}) {
  const filePath = useModelStore((s) => s.filePath);
  const order = Object.keys(targets);
  const accuracy = accuracyByEpoch(progress, targets, order);
  const hasAccuracy = accuracy.some((a) => a.accuracy !== null);
  const lastOutputs =
    finalOutputs ?? ((progress[progress.length - 1]?.outputs as unknown[] | undefined) ?? null);
  const pairs = lastOutputs ? outputsAgainstTargets(lastOutputs, targets, order) : null;
  if (!hasAccuracy && !pairs) return null;

  const accSeries: ChartSeries[] = [
    {
      name: "accuracy",
      hover: "Accuracy",
      node: "accuracy",
      port: "",
      element: "0",
      x: accuracy.map((a) => a.epoch),
      y: accuracy.map((a) => (a.accuracy === null ? null : Math.round(a.accuracy * 1000) / 10)),
    },
  ];
  const accData = plotTraces(accSeries, "Epoch");
  const accLayout = {
    ...chartLayout({ n: accuracy.reduce((m, a) => Math.max(m, a.epoch), 0), xTitle: "Epoch", yTitle: "Accuracy (%)", plotHeight: 150, entries: 1 }),
    yaxis: { title: { text: "Accuracy (%)" }, range: [0, 105], automargin: true },
  };

  // Outputs as filled dots, targets as open diamonds, each element its own colour.
  const pairSeries: ChartSeries[] = pairs
    ? pairs.flatMap((p, e) => [
        { ...p.output, colorIndex: e },
        { ...p.target, colorIndex: e },
      ])
    : [];
  const pairData = plotTraces(pairSeries).map((d, k) => ({
    ...d,
    mode: "markers",
    marker: { size: 9, symbol: k % 2 === 0 ? "circle" : "diamond-open", color: d.line.color },
  }));
  const n = pairs ? pairs[0].output.x.length : 0;
  const pairBase = chartLayout({ n, xTitle: "Trial", yTitle: "Value", plotHeight: 150, entries: legendEntries(pairSeries) });
  const pairLayout = {
    ...pairBase,
    showlegend: true,
    xaxis: { ...pairBase.xaxis, range: [0.5, Math.max(1, n) + 0.5] },
    shapes: [
      // A faint line at 0.5, where a stuck network's outputs sit.
      { type: "line" as const, xref: "paper" as const, x0: 0, x1: 1, y0: 0.5, y1: 0.5, line: { color: paletteColor("--pnv-border-light"), width: 1 } },
    ],
  };

  return (
    <div data-testid="learn-answer-charts">
      {hasAccuracy && (
        <div data-testid="learn-accuracy-chart" data-last={accSeries[0].y[accSeries[0].y.length - 1] ?? ""} style={{ marginBottom: 12 }}>
          <div style={CHART_TITLE_STYLE}>
            <span>Accuracy by Epoch</span>
            <ChartExportMenu
              what="Accuracy by Epoch"
              testId="learn-accuracy-chart"
              fileName={(ext) => chartFileName(filePath, "Accuracy by Epoch", ext)}
              figure={() => exportFigure(accData, accLayout, "Accuracy by Epoch")}
              csv={() => seriesCsv(accSeries, "epoch")}
            />
          </div>
          <div style={NOTE}>
            The share of trials whose output got its target: the largest element in the target's place for a one-hot target,
            otherwise every element within 0.5 of the target.
          </div>
          <Plot data={accData} layout={accLayout} config={{ responsive: true, displayModeBar: false }} style={{ width: "100%" }} />
        </div>
      )}
      {pairs && (
        <div data-testid="learn-targets-chart" style={{ marginBottom: 12 }}>
          <div style={CHART_TITLE_STYLE}>
            <span>Outputs against Targets</span>
            <ChartExportMenu
              what="Outputs against Targets"
              testId="learn-targets-chart"
              fileName={(ext) => chartFileName(filePath, "Outputs against Targets", ext)}
              figure={() => exportFigure(pairData, pairLayout, "Outputs against Targets")}
              csv={() => seriesCsv(pairSeries)}
            />
          </div>
          <div style={NOTE}>After the last epoch: each trial's output (dot) beside its target (open diamond).</div>
          <Plot data={pairData} layout={pairLayout} config={{ responsive: true, displayModeBar: false }} style={{ width: "100%" }} />
        </div>
      )}
    </div>
  );
}
