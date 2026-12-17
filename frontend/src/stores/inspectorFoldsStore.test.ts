import { beforeEach, describe, expect, it, vi } from "vitest";

const load = async () => {
  vi.resetModules();
  return import("./inspectorFoldsStore");
};

describe("the Inspector's folds (#770)", () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
  });

  it("are remembered, each section on its own", async () => {
    const first = await load();
    first.useInspectorFolds.getState().setOpen("ports", false);
    first.useInspectorFolds.getState().setOpen("inherited", true);
    const again = await load();
    expect(again.useInspectorFolds.getState().open).toEqual({ ports: false, inherited: true });
  });

  it("start afresh from anything that isn't theirs", async () => {
    for (const bad of ["not json", "[true]", "null", '{"ports":"no"}']) {
      kept.set("psyneuview.inspector.folds", bad);
      expect((await load()).useInspectorFolds.getState().open).toEqual({});
    }
  });
});
