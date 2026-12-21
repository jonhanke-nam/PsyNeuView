import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// #976: Save as this model's Library layout… saves the view on screen: the
// nested view's `positions`, or the inline view's `flatPositions` (#719).

vi.hoisted(() => {
  const data = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  };
});

const view = vi.hoisted(() => ({ flat: false, nesting: true }));
vi.mock("@/stores/modelStore", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/stores/modelStore")>()),
  usesFlatPositions: () => view.flat,
  modelHasNesting: () => view.nesting,
}));

import { useModelStore } from "@/stores/modelStore";
import { useGraphSettings } from "@/stores/graphSettingsStore";
import { saveLibraryLayout } from "./customLayouts";

const nodes = [
  { id: "a", position: { x: 1, y: 2 }, data: { varName: "a" } },
  { id: "cluster::inner", position: { x: 9, y: 9 }, data: {} },
];

describe("Save as this model's Library layout… (#976)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({}) }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("window", { confirm: vi.fn(() => true) });
    useModelStore.setState({ filePath: "/m/M.py", nodes: nodes as never });
    useGraphSettings.setState({ pytorch: false });
  });
  afterEach(() => vi.unstubAllGlobals());

  const sent = () => JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body);

  it("in the inline view, sends flatPositions and no nested positions", async () => {
    view.flat = true;
    expect(await saveLibraryLayout("backend/reference_models/M.pnlview.json")).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/model/save-library-layout");
    expect(sent()).toEqual({ file_path: "/m/M.py", flatPositions: { a: { x: 1, y: 2 } } });
    expect((window.confirm as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatch(/for the inline view\?.*nested view's layout stays/);
  });

  it("in the nested view, sends positions as before", async () => {
    view.flat = false;
    expect(await saveLibraryLayout("backend/reference_models/M.pnlview.json")).toBe(true);
    expect(sent()).toEqual({ file_path: "/m/M.py", positions: { a: { x: 1, y: 2 } } });
  });

  it("is refused in the PyTorch view, whose groups aren't the model's compositions", async () => {
    view.flat = true;
    useGraphSettings.setState({ pytorch: true });
    expect(await saveLibraryLayout("backend/reference_models/M.pnlview.json")).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
