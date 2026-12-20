/**
 * #913 C: a model opens on the Library layout PsyNeuView ships for it, in the
 * inlined view too (the default). EGO's shipped layout was made in the nested
 * view only (`positions`, no `flatPositions`), so EGO, the one shipped model
 * with a nested composition, opened in Automatic instead (CI run 50651653963).
 *
 * The graph is EGO's /model/load with the view inlined; regenerate it as the
 * nested fixtures are (backend/scripts/dump_reference_graphs.py), with flat=True.
 */
import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import type { Node } from "@xyflow/react";
import { useModelStore } from "@/stores/modelStore";
import { useGraphSettings } from "@/stores/graphSettingsStore";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const graph = () =>
  JSON.parse(readFileSync(path.join(HERE, "__fixtures__/referenceGraphs/inlined/Giallanza2024_ego_study2.json"), "utf8"));
const shipped = JSON.parse(
  readFileSync(path.join(HERE, "../../../backend/reference_models/Giallanza2024_ego_study2.pnlview.json"), "utf8"),
) as { positions: Record<string, { x: number; y: number }> };

function open(layout: unknown, pytorch = false): Node[] {
  useGraphSettings.setState({ flat: true, pytorch, layoutStyle: "layered", direction: "BT" });
  useModelStore.setState({ nodes: [], edges: [], autoLayout: true });
  useModelStore.getState().markFreshOpen();
  useModelStore.getState().loadModelFromServer(graph(), layout);
  return useModelStore.getState().nodes;
}

describe("EGO's shipped Library layout in the inlined view (#913 C)", () => {
  it("opens in Custom, the outer nodes and the memory's frame where the layout puts them", () => {
    const nodes = open(shipped);
    expect(useModelStore.getState().autoLayout).toBe(false);
    const byVar = new Map(nodes.map((n) => [(n.data as { varName?: string }).varName ?? n.id, n]));
    for (const key of ["state_input_layer", "previous_state_layer", "context_layer", "context_normalized", "prediction_layer", "context_bias"]) {
      expect(byVar.get(key)?.position, key).toEqual(shipped.positions[key]);
    }
    const frame = nodes.find((n) => n.id === "cluster::EM");
    expect(frame, "the memory composition's frame").toBeTruthy();
    // Its members stay inside it, placed relative to it.
    expect(nodes.filter((n) => n.parentId === "cluster::EM").length).toBeGreaterThan(3);
  });

  it("a layout of the inlined view's own is read as before", () => {
    const own = { version: 1, positions: shipped.positions, flatPositions: { state_input_layer: { x: 7, y: 9 } } };
    const nodes = open(own);
    expect(useModelStore.getState().autoLayout).toBe(false);
    expect(nodes.find((n) => (n.data as { varName?: string }).varName === "state_input_layer")?.position).toEqual({ x: 7, y: 9 });
  });

  it("no layout opens in Automatic", () => {
    open({ version: 1, positions: {} });
    expect(useModelStore.getState().autoLayout).toBe(true);
  });
});
