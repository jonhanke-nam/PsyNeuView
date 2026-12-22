import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Node } from "@xyflow/react";
import { useModelStore } from "@/stores/modelStore";
import { useLibraryLayoutStore } from "@/stores/libraryLayoutStore";
import { useGraphSettings } from "@/stores/graphSettingsStore";
import { usePortLayout } from "@/stores/portLayoutStore";
import { useHistoryStore } from "@/stores/historyStore";
import { keepOffLibraryLayout, onLibraryLayout, savePortOverrides } from "./customLayouts";
import type { SidecarView } from "./sidecarApi";

// #993 (#991 follow-up): a line reshaped, or a port moved, on the Library
// layout never changes it. As a node move does, it makes "My layout" first,
// one History step that Undo takes back, and the change is saved there.

const FILE = "/m/model.py";
const SHIPPED = {
  version: 1,
  positions: { a: { x: 0, y: 0 }, b: { x: 200, y: 0 } },
  flatPositions: { a: { x: 1, y: 1 } },
  edgeRoutes: { "a|out|b|in": { waypoints: [{ x: 100, y: 50 }] } },
  flatEdgeRoutes: { "a|out|b|in": { waypoints: [{ x: 9, y: 9 }] } },
  portPositions: { a: { "output:OUT": 1.5 } },
  label: "Library layout",
};
const placement = { perModel: null, default: "auto", effective: "lateral", managed: false } as const;
const view = (active: string): SidecarView => ({
  layouts: [
    { name: "Default", file: "model.pnlview.json", token: "Default", active: active === "Default" },
    { name: "Library", file: "model.Library.pnlview.json", token: "Library", label: "Library layout", active: active === "Library" },
    ...(active === "My layout"
      ? [{ name: "My layout", file: "model.My-layout.pnlview.json", token: "My-layout", label: "My layout", active: true }]
      : []),
  ],
  activeLayout: active,
  settings: [],
  activeSetting: null,
  placement,
});
const NODES = [
  { id: "a", position: { x: 0, y: 0 }, data: { label: "A", varName: "a" } },
  { id: "b", position: { x: 200, y: 0 }, data: { label: "B", varName: "b" } },
] as unknown as Node[];

let calls: { url: string; body: Record<string, unknown> }[];
let failNew = false;

beforeEach(() => {
  calls = [];
  failNew = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(init.body as string) : {};
      calls.push({ url, body });
      const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
      if (url.endsWith("/sidecars/layout-file")) {
        return json({ content: body.name === "Library" ? JSON.stringify(SHIPPED) : null });
      }
      if (url.endsWith("/sidecars/new-layout")) return failNew ? json({ detail: "disk full" }, 500) : json(view("My layout"));
      return json({});
    }),
  );
  useGraphSettings.setState({ flat: false, pytorch: false });
  useModelStore.setState({ filePath: FILE, autoLayout: false, sidecars: view("Library"), nodes: NODES, edges: [], lastLayoutPositions: SHIPPED.positions });
  useLibraryLayoutStore.setState({ filePath: FILE, info: { shipped: true, file: null, canSave: false, reason: null, libraryToken: "Library" } });
  usePortLayout.getState().clearAll();
  useHistoryStore.getState().clear();
});
afterEach(() => vi.unstubAllGlobals());

const last = <T,>(xs: T[]): T => xs[xs.length - 1];
const urls = () => calls.map((c) => c.url.replace("/api/model/", ""));

describe("a line reshaped on the Library layout (#993)", () => {
  it("makes My layout first, one Undo step with the reshape, and then may be saved", async () => {
    expect(onLibraryLayout()).toBe(true);
    const r = await keepOffLibraryLayout("Reshaped arrow a_to_b", NODES, "Your change to the line is", { reshapes: true });
    expect(r).toEqual({ save: true, recorded: true });
    // The copy is made before anything is saved, so nothing goes to the Library layout.
    expect(urls().indexOf("sidecars/new-layout")).toBeLessThan(urls().indexOf("save-layout"));
    expect(calls.find((c) => c.url.endsWith("/sidecars/new-layout"))!.body.label).toBe("My layout 2"); // the Default file is "My layout"
    expect(onLibraryLayout()).toBe(false);
    // The copy keeps the Library layout's ports and the other view's lines.
    expect(calls.find((c) => c.url.endsWith("/save-layout"))!.body).toEqual({
      file_path: FILE,
      portPositions: SHIPPED.portPositions,
      flatEdgeRoutes: SHIPPED.flatEdgeRoutes,
    });
    const step = last(useHistoryStore.getState().past);
    expect(step.description).toBe("Reshaped arrow a_to_b");
    expect(step.reshapes).toBe(true);
    // Undo takes the new layout's file away.
    expect(step.layoutFiles?.before).toEqual({ "My-layout": null });
  });

  it("on any other layout, is saved where it is, with no layout made", async () => {
    useModelStore.setState({ sidecars: view("Default") });
    expect(await keepOffLibraryLayout("Reshaped arrow a_to_b", NODES, "x", { reshapes: true })).toEqual({ save: true, recorded: false });
    expect(calls).toEqual([]);
  });

  it("is not saved at all when My layout couldn't be made", async () => {
    failNew = true;
    expect(await keepOffLibraryLayout("Reshaped arrow a_to_b", NODES, "x", { reshapes: true })).toEqual({ save: false, recorded: false });
    expect(urls()).not.toContain("save-layout");
  });
});

describe("a port moved on the Library layout (#993)", () => {
  it("is saved to My layout, made first", async () => {
    usePortLayout.getState().setOverride("a", "output:OUT", 0.5);
    await savePortOverrides("a");
    const saves = calls.filter((c) => c.url.endsWith("/save-layout")).map((c) => c.body);
    expect(urls().indexOf("sidecars/new-layout")).toBeLessThan(urls().indexOf("save-layout"));
    expect(last(saves)).toEqual({ file_path: FILE, portPositions: { a: { "output:OUT": 0.5 } } });
    expect(last(useHistoryStore.getState().past).description).toBe("Moved a port of A");
  });

  it("on another layout, is saved where it is", async () => {
    useModelStore.setState({ sidecars: view("Default") });
    usePortLayout.getState().setOverride("a", "output:OUT", 0.5);
    await savePortOverrides("a");
    expect(urls()).toEqual(["save-layout"]);
  });
});
