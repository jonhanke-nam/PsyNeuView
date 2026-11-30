/**
 * A frame button's rebuild redraws from the kept description when it can,
 * and loads the model when it must (#467).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rebuildGraph } from "@/utils/graphView";
import { forgetLoads, rememberLoad } from "@/utils/foldCache";
import { useModelStore } from "@/stores/modelStore";
import { useGraphSettings } from "@/stores/graphSettingsStore";

const nestedComps = [{ name: "outer", flattened: false, childCompositions: ["inner"], nodes: [] }];
const flatComps = [{ name: "outer", flattened: true, childCompositions: ["inner"], nodes: [] }];
const LAYOUT = { positions: { a: { x: 1, y: 2 } } };

let calls: string[] = [];
let fingerprintNow = "fp1";
const load = vi.fn();

function mockFetch() {
  globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
    const u = String(url);
    calls.push(u);
    if (u.includes("/api/model/redraw-check")) {
      return new Response(JSON.stringify({ fingerprint: fingerprintNow, layout: LAYOUT, labels: null, bundle: [], sidecars: null }));
    }
    return new Response(JSON.stringify({ model: { compositions: nestedComps }, source: "src", layout: null }));
  }) as typeof fetch;
}

beforeEach(() => {
  calls = [];
  fingerprintNow = "fp1";
  load.mockReset();
  mockFetch();
  forgetLoads();
  useGraphSettings.setState({ flat: true, pytorch: false });
  useModelStore.setState({ filePath: "/m.py", source: "src", savedSource: "src", previewPath: null, loadModelFromServer: load });
  rememberLoad(
    "/m.py",
    "src",
    { compositions: flatComps, buildFingerprint: "fp1", nestedView: { compositions: nestedComps, diagnostics: null } },
    { flat: true, pytorch: false },
    true,
  );
  // Folding leaves the flattened view.
  useGraphSettings.setState({ flat: false });
});

afterEach(() => vi.restoreAllMocks());

describe("rebuildGraph (#467)", () => {
  it("redraws a fold from the kept nested description, with the layout read fresh, and no load", async () => {
    expect(await rebuildGraph("Collapsed inner")).toBeNull();
    expect(calls).toEqual(["/api/model/redraw-check"]);
    expect(load).toHaveBeenCalledTimes(1);
    const [model, layout, , , , opts] = load.mock.calls[0];
    expect(model.compositions).toEqual(nestedComps);
    expect(layout).toEqual(LAYOUT);
    expect(opts).toEqual({ step: "Collapsed inner" });
  });

  it("loads the model when the file has changed since", async () => {
    fingerprintNow = "fp2";
    expect(await rebuildGraph()).toBeNull();
    expect(calls).toEqual(["/api/model/redraw-check", "/api/model/load"]);
  });

  it("loads the model when the editor holds unsaved text", async () => {
    useModelStore.setState({ source: "src edited" });
    await rebuildGraph();
    expect(calls).toEqual(["/api/model/load"]);
  });

  it("loads the model when nothing is kept for the view", async () => {
    useGraphSettings.setState({ pytorch: true });
    await rebuildGraph();
    expect(calls).toEqual(["/api/model/load"]);
  });

  it("loads the model when the check fails", async () => {
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      calls.push(String(url));
      if (String(url).includes("redraw-check")) return new Response("{}", { status: 500 });
      return new Response(JSON.stringify({ model: { compositions: nestedComps }, source: "src" }));
    }) as typeof fetch;
    await rebuildGraph();
    expect(calls).toEqual(["/api/model/redraw-check", "/api/model/load"]);
  });

  it("does not redraw an old model over one opened while the check was out", async () => {
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      calls.push(String(url));
      if (String(url).includes("redraw-check")) {
        useModelStore.setState({ filePath: "/other.py" });
        return new Response(JSON.stringify({ fingerprint: "fp1" }));
      }
      return new Response(JSON.stringify({ model: { compositions: [] }, source: "x" }));
    }) as typeof fetch;
    await rebuildGraph();
    expect(load.mock.calls.every(([m]) => m.compositions !== nestedComps)).toBe(true);
  });
});
