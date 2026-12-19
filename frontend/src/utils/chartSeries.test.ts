import { describe, expect, it } from "vitest";
import {
  chartFileName,
  chartLayout,
  epochCsv,
  indexAxis,
  indexTickStep,
  legendEntries,
  nodeValueSeries,
  outputPortCharts,
  plotTraces,
  seriesColorToken,
  seriesCsv,
  type ChartNode,
} from "./chartSeries";

// #615: the run charts made correct and usable.

const STROOP_NODES: ChartNode[] = [
  { label: "decision", varName: "decision", outputPorts: [{ name: "DECISION_VARIABLE" }, { name: "RESPONSE_TIME" }] },
  { label: "output", varName: "output", outputPorts: [{ name: "RESULT" }] },
];

describe("Composition Output: one chart per output port", () => {
  const run = {
    outputNames: ["decision", "decision"],
    outputPortNames: ["DECISION_VARIABLE", "RESPONSE_TIME"],
    results: [
      { trial: 0, output: [[0.5], [12]] },
      { trial: 1, output: [[-0.25], [30]] },
    ],
  };

  it("charts every port, not only the first, named by node and port", () => {
    const charts = outputPortCharts(run, STROOP_NODES, null);
    expect(charts.map((c) => c.title)).toEqual(["decision: DECISION_VARIABLE", "decision: RESPONSE_TIME"]);
    expect(charts[1].series[0].y).toEqual([12, 30]);
    expect(charts[1].series[0].x).toEqual([1, 2]);
  });

  it("gives two one-number outputs different colours", () => {
    const [a, b] = outputPortCharts(run, STROOP_NODES, null);
    expect(a.series[0].colorIndex).toBe(0);
    expect(b.series[0].colorIndex).toBe(1);
  });

  it("names elements from the element-names file, and hovers with name and place", () => {
    const charts = outputPortCharts(
      { outputNames: ["output"], results: [{ trial: 0, output: [[0.9, 0.1]], labels: [["red"]] }] },
      [{ label: "output", varName: "output", outputPorts: [{ name: "RESULT" }] }],
      { output: { element_names: ["evidence_red", "evidence_green"] } },
    );
    expect(charts[0].title).toBe("output");
    expect(charts[0].series.map((s) => s.name)).toEqual(["evidence_red", "evidence_green"]);
    expect(charts[0].series[0].hover).toBe("evidence_red (output[0])");
    expect(charts[0].series[0].labels).toEqual(["red"]);
    // Within a chart of a vector, each element takes the next colour.
    expect(charts[0].series.map((s) => s.colorIndex)).toEqual([0, 1]);
  });

  it("falls back to places without names, and to the node's name without port names", () => {
    const charts = outputPortCharts({ results: [{ trial: 0, output: [[1, 2, 3]] }], outputNames: ["OUT-3"] }, [], null);
    expect(charts[0].title).toBe("OUT");
    expect(charts[0].series.map((s) => s.name)).toEqual(["OUT[0]", "OUT[1]", "OUT[2]"]);
  });
});

describe("Node Values by Trial", () => {
  it("keeps every port of a node, named by port", () => {
    const series = nodeValueSeries(
      { logs: { decision: { trials: [0, 1], values: [[[0.5], [12]], [[-0.25], [30]]] } } },
      STROOP_NODES,
      null,
    );
    expect(series.map((s) => s.name)).toEqual(["decision: DECISION_VARIABLE", "decision: RESPONSE_TIME"]);
    expect(series[1].y).toEqual([12, 30]);
    expect(series[1].port).toBe("RESPONSE_TIME");
  });

  it("uses element names and the node's PsyNeuLink labels, per trial and port", () => {
    const series = nodeValueSeries(
      {
        logs: { "response-2": { trials: [0, 1], values: [[[1, 0]], [[0, 1]]] } },
        nodeOutputLabels: { response: [[["red"]], [["green"]]] },
      },
      [{ label: "response", varName: "response", outputPorts: [{ name: "CHOICE" }] }],
      { response: { element_names: ["say_red", "say_green"] } },
    );
    expect(series.map((s) => s.name)).toEqual(["say_red", "say_green"]);
    expect(series[0].hover).toBe("say_red (response[0])");
    expect(series[0].labels).toEqual(["red", "green"]);
    expect(series[0].node).toBe("response");
  });
});

describe("colours", () => {
  it("gives the first five series the chart colours in the colour-blind-safe order, then grey", () => {
    expect([0, 1, 2, 3, 4, 5, 9].map(seriesColorToken)).toEqual([
      "--pnv-chart-1", // blue
      "--pnv-chart-2", // orange
      "--pnv-chart-5", // purple
      "--pnv-chart-3", // green
      "--pnv-chart-6", // pink
      "--pnv-chart-other",
      "--pnv-chart-other",
    ]);
  });

  it("folds the grey series into one legend entry, all solid", () => {
    const series = Array.from({ length: 8 }, (_, i) => ({
      name: `s${i}`, hover: `s${i}`, node: "n", port: "", element: String(i), x: [1], y: [i],
    }));
    const traces = plotTraces(series);
    expect(traces.filter((t) => t.showlegend !== false).map((t) => t.name)).toEqual(["s0", "s1", "s2", "s3", "s4", "3 more"]);
    expect(traces.every((t) => t.line.dash === undefined)).toBe(true);
    expect(legendEntries(series)).toBe(6);
  });

  it("hovers with the name, the trial, the value and the label", () => {
    const [t] = plotTraces([
      { name: "say_red", hover: "say_red (response[0])", node: "response", port: "", element: "say_red", x: [1, 2], y: [1, null], labels: ["red", null] },
    ]);
    expect(t.customdata[0]).toBe("say_red (response[0])<br>Trial 1: 1<br>PsyNeuLink label: red");
    expect(t.customdata[1]).toBe("say_red (response[0])<br>Trial 2: no value");
  });
});

describe("axis and legend", () => {
  it("ticks every 1, 5 or 10 trials by N, then round steps", () => {
    expect([1, 5, 12, 13, 50, 60, 61, 150, 500, 5000].map(indexTickStep)).toEqual([1, 1, 1, 5, 5, 5, 10, 10, 50, 500]);
  });

  it("runs the axis over exactly 1…N, unrotated", () => {
    expect(indexAxis(50, "Trial")).toMatchObject({ range: [1, 50], dtick: 5, tickangle: 0, autorange: false });
    expect(indexAxis(5, "Trial")).toMatchObject({ range: [1, 5], dtick: 1, tick0: 1 });
    expect(indexAxis(1, "Trial").range).toEqual([0.5, 1.5]);
  });

  it("puts the legend above the plot, with room for its rows, never over the Trial title", () => {
    const layout = chartLayout({ n: 10, xTitle: "Trial", yTitle: "Value", plotHeight: 200, entries: 6 });
    expect(layout.legend).toMatchObject({ orientation: "h", y: 1, yanchor: "bottom" });
    expect(layout.margin.t).toBeGreaterThanOrEqual(60);
    expect(layout.height).toBe(200 + layout.margin.t + layout.margin.b);
    expect(chartLayout({ n: 10, xTitle: "Trial", yTitle: "Value", entries: 1 }).showlegend).toBe(false);
  });
});

describe("export", () => {
  it("writes the CSV in long format, one row per point, leaving out trials with no value", () => {
    const csv = seriesCsv([
      { name: "decision: RESPONSE_TIME", hover: "", node: "decision", port: "RESPONSE_TIME", element: "0", x: [1, 2, 3], y: [12, null, 30] },
      { name: "evidence_red", hover: "", node: "output", port: "RESULT", element: "evidence_red", x: [1], y: [0.5] },
    ]);
    expect(csv).toBe(
      "trial,node,port,element,value\n" +
        "1,decision,RESPONSE_TIME,0,12\n" +
        "3,decision,RESPONSE_TIME,0,30\n" +
        "1,output,RESULT,evidence_red,0.5\n",
    );
  });

  it("writes the Learn chart's CSV by epoch", () => {
    expect(epochCsv([{ epoch: 1, loss: 0.5 }, { epoch: 2, loss: 0.25 }], "Loss")).toBe("epoch,metric,value\n1,Loss,0.5\n2,Loss,0.25\n");
  });

  it("names the file after the model and the chart", () => {
    expect(chartFileName("/m/stroop_reference_basic.py", "Composition Output · decision: RESPONSE_TIME", "png")).toBe(
      "stroop_reference_basic.composition-output-decision-response_time.png",
    );
    expect(chartFileName(null, "Node Values by Trial", "csv")).toBe("model.node-values-by-trial.csv");
  });
});

describe("review follow-ups", () => {
  it("matches a node by its exact name before dropping a -N suffix", async () => {
    const { findChartNode } = await import("./chartSeries");
    const nodes = [{ label: "A" }, { label: "A-2" }];
    expect(findChartNode(nodes, "A-2")?.label).toBe("A-2");
    expect(findChartNode([{ label: "A" }], "A-7")?.label).toBe("A");
  });

  it("puts a trial's label on its last point only when a node ran several times in it", () => {
    const [s] = nodeValueSeries(
      { logs: { r: { trials: [0, 0, 1], values: [5, 6, 7] } }, nodeOutputLabels: { r: [[["x"]], [["y"]]] } },
      [],
      null,
    );
    expect(s.labels).toEqual([null, "x", "y"]);
  });
});
