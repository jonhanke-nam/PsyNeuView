/**
 * Plot nodes (#615 A and B): a picker of the run's logged nodes, grouped by
 * role, with what the model logs itself (Botvinick's DECISION ENERGY) beside
 * them; then one small chart per choice, each on its own scale. A vector is
 * drawn as lines of up to five chosen elements, or as a trial × element
 * heatmap, the default above ten elements. Each chart exports as PNG, SVG,
 * CSV and YAML, or copies the PsyNeuLink code that reads the same values.
 * The logic is utils/runPlots.ts.
 */

import { useMemo, useState, type CSSProperties } from "react";
import { Button } from "@/components/common/Button";
import { useModelStore } from "@/stores/modelStore";
import type { ChartNode } from "@/utils/chartSeries";
import {
  MAX_LINES,
  PLOT_GROUPS,
  chosenSeries,
  defaultChoice,
  defaultView,
  plotItems,
  plotYaml,
  pnlSnippet,
  type PlotItem,
  type PlotRun,
} from "@/utils/runPlots";
import { RunChartPlot } from "./RunChartPlot";

/** What the exports say about the run, beside the data. */
export interface RunContext {
  model: string | null;
  psyneulink: string | null;
  call: string | null;
  composition: string;
}

/** A chip that is on or off: a small Button, tinted when on. */
const ON: CSSProperties = {
  background: "var(--pnv-primary-tint)",
  borderColor: "var(--pnv-primary-tint-border)",
  color: "var(--pnv-primary-text-on-tint)",
};

export function useRunContext(results: { pnlCall?: string; compositionName?: string; chosenComposition?: string | null }): RunContext {
  const filePath = useModelStore((s) => s.filePath);
  const psyneulink = useModelStore((s) => (s.diagnostics?.pnlVersion as string | undefined) ?? null);
  return {
    model: filePath ? filePath.split("/").pop() ?? filePath : null,
    psyneulink,
    call: results.pnlCall ?? null,
    composition: results.chosenComposition || results.compositionName || "comp",
  };
}

export function NodePlots({ results }: { results: PlotRun & { pnlCall?: string; compositionName?: string; chosenComposition?: string | null } }) {
  const storeNodes = useModelStore((s) => s.nodes);
  const modelLabels = useModelStore((s) => s.modelLabels);
  const nodes = useMemo(() => storeNodes.map((n) => (n.data ?? {}) as ChartNode), [storeNodes]);
  const items = useMemo(() => plotItems(results, nodes, modelLabels), [results, nodes, modelLabels]);
  const context = useRunContext(results);
  // Null until the first pick: then what the model logs itself.
  const [picked, setPicked] = useState<string[] | null>(null);
  const chosen = (picked ?? defaultChoice(items)).filter((k) => items.some((i) => i.key === k));
  const toggle = (key: string) =>
    setPicked(chosen.includes(key) ? chosen.filter((k) => k !== key) : [...chosen, key]);

  if (items.length === 0) return null;
  return (
    <div data-testid="node-plots" data-chosen={chosen.join("|")} style={{ marginTop: 12 }}>
      <div style={{ fontSize: "var(--pnv-fs-12)", fontWeight: 600, color: "var(--pnv-text-body)", marginBottom: 4 }}>
        Plot nodes
      </div>
      <div style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-hint)", marginBottom: 6 }}>
        Each node you pick gets its own chart and scale. Items marked “logged by the model” are ones the model’s code logs
        itself.
      </div>
      <div data-testid="node-plots-picker" style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 8 }}>
        {PLOT_GROUPS.map((group) => {
          const inGroup = items.filter((i) => i.group === group);
          if (inGroup.length === 0) return null;
          return (
            <div key={group} role="group" aria-label={group} style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
              <span style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-secondary)", minWidth: 96 }}>{group}</span>
              {inGroup.map((i) => {
                const on = chosen.includes(i.key);
                return (
                  <Button
                    key={i.key}
                    kind="small"
                    aria-pressed={on}
                    data-testid={`node-plots-pick-${i.key}`}
                    data-tip={
                      i.own
                        ? `${i.title}: logged by the model itself (${i.node}.log.set_log_conditions("${i.item}"))`
                        : `${i.title}: its value, ${i.series.length} element${i.series.length === 1 ? "" : "s"}`
                    }
                    onClick={() => toggle(i.key)}
                    style={on ? ON : undefined}
                  >
                    {on ? "✓ " : ""}
                    {i.own ? `${i.title} (logged by the model)` : i.title}
                  </Button>
                );
              })}
            </div>
          );
        })}
      </div>
      {chosen.length === 0 && (
        <div style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-hint)" }}>Pick nodes above to plot them.</div>
      )}
      {chosen.map((key) => {
        const item = items.find((i) => i.key === key)!;
        return <NodePlot key={key} item={item} context={context} />;
      })}
    </div>
  );
}

function NodePlot({ item, context }: { item: PlotItem; context: RunContext }) {
  const [view, setView] = useState<"lines" | "heatmap">(() => defaultView(item));
  const [elements, setElements] = useState<number[] | null>(null);
  const vector = item.series.length > 1;
  const shown = view === "heatmap" ? item.series : chosenSeries(item.series, elements);
  const picks = elements ?? item.series.slice(0, MAX_LINES).map((_, i) => i);
  const flip = (e: number) =>
    setElements(picks.includes(e) ? picks.filter((p) => p !== e) : picks.length < MAX_LINES ? [...picks, e] : picks);
  const testId = `node-plot-${item.key.replace(/[^A-Za-z0-9_-]+/g, "-")}`;

  const tools = vector ? (
    <span role="group" aria-label="Draw as" style={{ display: "inline-flex", gap: 2 }}>
      {(["lines", "heatmap"] as const).map((v) => (
        <Button
          key={v}
          kind="small"
          aria-pressed={view === v}
          data-testid={`${testId}-${v}`}
          data-tip={v === "lines" ? `Up to ${MAX_LINES} elements as lines` : "Every element by trial, shaded light (low) to dark (high)"}
          onClick={() => setView(v)}
          style={view === v ? ON : undefined}
        >
          {v === "lines" ? "Lines" : "Heatmap"}
        </Button>
      ))}
    </span>
  ) : null;

  return (
    <div style={{ marginBottom: 10 }}>
      <RunChartPlot
        title={item.title}
        heading={<span style={{ fontWeight: 500 }}>{item.title}</span>}
        series={shown}
        view={view}
        yTitle={item.item === "value" ? "Value" : item.item}
        testId={testId}
        plotHeight={140}
        tools={tools}
        yaml={() => plotYaml({ chart: item.title, model: context.model, psyneulink: context.psyneulink, call: context.call, series: shown })}
        snippet={() => pnlSnippet({ composition: context.composition, call: context.call, items: [item] })}
      />
      {view === "lines" && item.series.length > MAX_LINES && (
        <div data-testid={`${testId}-elements`} role="group" aria-label="Elements" style={{ display: "flex", flexWrap: "wrap", gap: 3, marginTop: 2 }}>
          {item.series.map((s, e) => {
            const on = picks.includes(e);
            const full = !on && picks.length >= MAX_LINES;
            return (
              <Button
                key={e}
                kind="small"
                aria-pressed={on}
                disabled={full}
                data-tip={full ? `${MAX_LINES} at most: unpick one first` : s.hover}
                onClick={() => flip(e)}
                style={on ? ON : undefined}
              >
                {s.name}
              </Button>
            );
          })}
        </div>
      )}
    </div>
  );
}
