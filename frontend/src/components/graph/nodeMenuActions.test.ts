/**
 * The node menu's one list of model actions: the controller items (#658)
 * live beside the learning items (#657), and show on a composition's frame only.
 */
import type { Node } from "@xyflow/react";
import { afterEach, describe, expect, it } from "vitest";

import { useModelStore } from "@/stores/modelStore";
import { NODE_MENU_ACTIONS, type NodeMenuContext } from "./nodeMenuActions";

const frame = { id: "comp", type: "compositionNode", position: { x: 0, y: 0 }, data: { label: "comp", varName: "comp" } } as Node;
const mech = { id: "a", type: "mechanismNode", position: { x: 0, y: 0 }, data: { label: "a", varName: "a", type: "TransferMechanism" } } as Node;

function labels(ctx: NodeMenuContext): Record<string, string> {
  const out: Record<string, string> = {};
  for (const action of NODE_MENU_ACTIONS) {
    const label = action.label(ctx);
    if (label) out[action.id] = label;
  }
  return out;
}

function setControl(controller: null | { name: string }) {
  useModelStore.setState({
    nodes: [frame, mech],
    compositionControl: { comp: { name: "comp", nodes: [], controller } },
  } as never);
}

afterEach(() => useModelStore.setState({ nodes: [], compositionControl: {} } as never));

describe("node menu model actions", () => {
  it("offers Add a controller on a composition's frame without one", () => {
    setControl(null);
    const l = labels({ nodeId: "comp", selectionIds: ["comp"] });
    expect(l.controller).toBe("Add a controller to this composition…");
    expect(l["remove-controller"]).toBeUndefined();
  });

  it("offers Edit and Remove controller when the composition has one", () => {
    setControl({ name: "OCM" });
    const l = labels({ nodeId: "comp", selectionIds: ["comp"] });
    expect(l.controller).toBe("Edit controller…");
    expect(l["remove-controller"]).toBe("Remove controller");
  });

  it("offers no controller items on a mechanism or a multi-selection", () => {
    setControl({ name: "OCM" });
    expect(labels({ nodeId: "a", selectionIds: ["a"] }).controller).toBeUndefined();
    const multi = labels({ nodeId: "comp", selectionIds: ["comp", "a"] });
    expect(multi.controller).toBeUndefined();
    expect(multi["remove-controller"]).toBeUndefined();
  });

  it("keeps the controller items before the learning items", () => {
    const ids = NODE_MENU_ACTIONS.map((a) => a.id);
    expect(ids.indexOf("controller")).toBeLessThan(ids.indexOf("add-learning"));
  });
});
