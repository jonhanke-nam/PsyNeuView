import { describe, expect, it } from "vitest";
import { bundleEntryId, bundleFromSidecars, stillThere, type BundleEntry } from "./sideFileBundle";
import type { SidecarView } from "./sidecarApi";

const before: BundleEntry[] = [
  { kind: "source", name: "m.py" },
  { kind: "labels", variant: "Default", name: "m.elements.yaml" },
  { kind: "layout", variant: "Default", name: "m.pnlview.json" },
  { kind: "weights", name: "m.weights.yaml" },
];

const view = (layouts: string[], settings: string[]): SidecarView => ({
  layouts: layouts.map((n) => ({ name: n, file: n === "Default" ? "m.pnlview.json" : `m.${n}.pnlview.json`, active: false })),
  activeLayout: layouts[0] ?? null,
  settings: settings.map((n) => ({ name: n, file: `m.${n}.elements.yaml`, active: false })),
  activeSetting: settings[0] ?? null,
  placement: { perModel: null, default: "auto", effective: "lateral", managed: false },
});

describe("the editor's list of side files (#606 B3, B6)", () => {
  it("follows an added or deleted layout, keeping the code and the weights", () => {
    const next = bundleFromSidecars(before, view(["Default", "talk"], ["Default"]));
    expect(next.map(bundleEntryId)).toEqual(["source", "labels:Default", "layout:Default", "layout:talk", "weights:"]);
    const fewer = bundleFromSidecars(next, view(["talk"], []));
    expect(fewer.map(bundleEntryId)).toEqual(["source", "layout:talk", "weights:"]);
  });

  it("leaves out a file the index lists but that is gone", () => {
    const v = view(["Default"], []);
    v.layouts[0].missing = true;
    expect(bundleFromSidecars(before, v).map(bundleEntryId)).toEqual(["source", "weights:"]);
  });

  it("keeps a side file shown while it is still there, and not once it is gone", () => {
    expect(stillThere(before, "layout:Default")).toBe(true);
    expect(stillThere(before, "layout:talk")).toBe(false);
    expect(stillThere([], "source")).toBe(true);
  });
});
