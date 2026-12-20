/**
 * The bundled reference models' graphs, as /model/load gives them, for layout
 * tests (#915). Regenerate with backend/scripts/dump_reference_graphs.py.
 */
import { readFileSync, readdirSync } from "fs";
import path from "path";
import type { Node } from "@xyflow/react";
import { useModelStore } from "@/stores/modelStore";
import { useGraphSettings } from "@/stores/graphSettingsStore";
import type { LayoutStyle } from "@/stores/graphSettingsStore";

export const REFERENCE_MODELS = readdirSync(__dirname)
  .filter((f) => f.endsWith(".json"))
  .map((f) => f.slice(0, -5))
  .sort();

export function referenceGraph(name: string): any {
  return JSON.parse(readFileSync(path.join(__dirname, `${name}.json`), "utf8"));
}

/**
 * The model opened in the store with an automatic layout of `style`, flowing
 * bottom-to-top (the default). Without show_graph's answers unless `showGraph`
 * is asked for, so Like show_graph falls back as it does before they arrive.
 */
export function laidOut(name: string, style: LayoutStyle, opts: { showGraph?: boolean } = {}): Node[] {
  const model = referenceGraph(name);
  if (!opts.showGraph) delete model.showGraph;
  useGraphSettings.setState({ layoutStyle: style, direction: "BT" });
  useModelStore.setState({ nodes: [], edges: [], autoLayout: true });
  useModelStore.getState().loadModelFromServer(model);
  return useModelStore.getState().nodes;
}
