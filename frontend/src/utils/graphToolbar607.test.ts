import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  automaticButtonText,
  listedLayoutStyles,
  useGraphLayoutDefaultStore,
} from "@/stores/graphLayoutDefaultStore";
import { customButtonText, layoutName, layoutNameProblem, needsFirstName, nextCustomName, FIRST_LAYOUT_NAME } from "./customLayouts";
import { MODEL_LAYOUT_STYLE_KEY, modelLayoutChoice, stylesInUse } from "@/stores/modelLayoutStyleStore";
import { applyModelLayoutChoice, setModelDirection, setModelStyle, modelHasOwnStyle } from "./modelLayoutChoice";
import { useGraphSettings } from "@/stores/graphSettingsStore";
import { developerStylesNoticeText } from "./developerStylesNotice";
import type { SidecarView } from "./sidecarApi";

// The graph toolbar's layout switch and menus (#607).

// Node has no localStorage; a small stand-in, there before the stores load.
vi.hoisted(() => {
  const data = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  };
});

const view = (layouts: { name: string; label?: string; active?: boolean; missing?: boolean }[]) =>
  ({ layouts: layouts.map((l) => ({ active: false, ...l })), activeLayout: layouts.find((l) => l.active)?.name ?? null }) as unknown as SidecarView;

describe("the switch's words", () => {
  it("Automatic alone in the default style, named otherwise", () => {
    expect(automaticButtonText("layered", "layered")).toBe("Automatic");
    expect(automaticButtonText("radial", "layered")).toBe("Automatic: Radial");
    expect(automaticButtonText("layered", "radial")).toBe("Automatic: Standard");
  });

  it("Custom names the layout in use only once there are two", () => {
    expect(customButtonText(null)).toBe("Custom");
    expect(customButtonText(view([{ name: "Default", active: true }]))).toBe("Custom");
    expect(customButtonText(view([{ name: "Default", label: "Original" }, { name: "talk", label: "Talk version", active: true }]))).toBe(
      "Custom: Talk version",
    );
  });

  it("never shows Default: the first layout is Original until named", () => {
    expect(layoutName({ name: "Default" })).toBe(FIRST_LAYOUT_NAME);
    expect(layoutName({ name: "Default", label: "Poster" })).toBe("Poster");
    expect(layoutName({ name: "talk" })).toBe("talk");
  });

  it("Radial and Force are listed only in Developer mode, or while in use", () => {
    expect(listedLayoutStyles(false).map((s) => s.id)).toEqual(["showgraph", "layered"]);
    expect(listedLayoutStyles(true).map((s) => s.id)).toEqual(["showgraph", "layered", "radial", "force"]);
    expect(listedLayoutStyles(false, ["force"]).map((s) => s.id)).toEqual(["showgraph", "layered", "force"]);
    expect(listedLayoutStyles(true).filter((s) => s.developer).every((s) => s.hint.startsWith("Developer:"))).toBe(true);
  });
});

describe("naming custom layouts", () => {
  it("asks for the first layout's name only when the second is made", () => {
    expect(needsFirstName(view([{ name: "Default", active: true }]))).toBe(true);
    // A fresh model whose first layout isn't listed yet: it is named too.
    expect(needsFirstName(view([]))).toBe(true);
    expect(needsFirstName(view([{ name: "Default", active: true, missing: true }]))).toBe(true);
    expect(needsFirstName(view([{ name: "Default", label: "Poster" }]))).toBe(false);
    expect(needsFirstName(view([{ name: "Default" }, { name: "talk", label: "Talk" }]))).toBe(false);
  });

  it("names must be given, short, and different", () => {
    expect(layoutNameProblem("  ", [])).toBe("Give it a name");
    expect(layoutNameProblem("x".repeat(61), [])).toBe("At most 60 characters");
    expect(layoutNameProblem("talk", ["Talk"])).toMatch(/already a layout/);
    expect(layoutNameProblem("Talk", [], "talk")).toBe("The two layouts need different names");
    expect(layoutNameProblem("Talk", ["Original"], "Original")).toBeNull();
  });
});

describe("a style picked on the toolbar is the model's own (#607 B1, B6, B7)", () => {
  beforeEach(() => {
    localStorage.clear();
    useGraphLayoutDefaultStore.setState({ style: "showgraph" });
    useGraphSettings.setState({ layoutStyle: "showgraph", direction: "BT" });
  });

  it("changes this model only; another opens in the default", () => {
    setModelStyle("/m/a.py", "layered");
    setModelDirection("/m/a.py", "LR");
    expect(modelLayoutChoice("/m/a.py")).toEqual({ style: "layered", direction: "LR" });
    expect(useGraphLayoutDefaultStore.getState().style).toBe("showgraph");

    applyModelLayoutChoice("/m/b.py");
    expect(useGraphSettings.getState().layoutStyle).toBe("showgraph");
    expect(modelHasOwnStyle("/m/b.py")).toBe(false);

    applyModelLayoutChoice("/m/a.py");
    expect(useGraphSettings.getState().layoutStyle).toBe("layered");
    expect(useGraphSettings.getState().direction).toBe("LR");
  });

  it("Standard draws bottom-up but keeps the Layered direction for later (B6)", () => {
    setModelStyle("/m/a.py", "layered");
    setModelDirection("/m/a.py", "LR");
    setModelStyle("/m/a.py", "showgraph");
    expect(useGraphSettings.getState().direction).toBe("BT");
    setModelStyle("/m/a.py", "layered");
    expect(useGraphSettings.getState().direction).toBe("LR");
  });

  it("ignores what it can't read", () => {
    localStorage.setItem(MODEL_LAYOUT_STYLE_KEY, JSON.stringify({ "/m/a.py": { style: "spiral", direction: "up" } }));
    expect(modelLayoutChoice("/m/a.py")).toEqual({});
    localStorage.setItem(MODEL_LAYOUT_STYLE_KEY, "not json");
    expect(stylesInUse()).toEqual([]);
  });

  it("someone using a developer style is told once what changed", () => {
    expect(developerStylesNoticeText(["showgraph", "layered"])).toBeNull();
    expect(developerStylesNoticeText(["force"])).toMatch(/^Force, the automatic style you use, is now under Developer mode/);
    expect(developerStylesNoticeText(["radial", "force", "force"])).toMatch(/^Radial and Force/);
  });
});

describe("view options are remembered across launches (#607)", () => {
  it("saves a change, and a new page starts from it", async () => {
    localStorage.clear();
    useGraphSettings.getState().setShowProjectionNames(true);
    useGraphSettings.getState().setEdgeRouting("smoothstep");
    useGraphSettings.getState().setShowController(false);
    const saved = JSON.parse(localStorage.getItem("psyneuview.graph.viewOptions") ?? "{}");
    expect(saved).toMatchObject({ showProjectionNames: true, edgeRouting: "smoothstep", showController: false });

    // A new page: the store is made again from what was saved.
    vi.resetModules();
    const fresh = await import("@/stores/graphSettingsStore");
    const s = fresh.useGraphSettings.getState();
    expect(s.showProjectionNames).toBe(true);
    expect(s.edgeRouting).toBe("smoothstep");
    expect(s.showController).toBe(false);
  });

  it("drops a stored value the option doesn't take", async () => {
    localStorage.setItem("psyneuview.graph.viewOptions", JSON.stringify({ edgeRouting: "zigzag", arrowheadSize: "big", showDimensions: true }));
    vi.resetModules();
    const fresh = await import("@/stores/graphSettingsStore");
    const s = fresh.useGraphSettings.getState();
    expect(s.edgeRouting).toBe("spline");
    expect(typeof s.arrowheadSize).toBe("number");
    expect(s.showDimensions).toBe(true);
  });
});

describe("a move on the Library layout makes a custom layout of your own (#913)", () => {
  it("is called the first Custom N not taken", () => {
    expect(nextCustomName(["Library layout"])).toBe("Custom 1");
    expect(nextCustomName(["Library layout", "custom 1", "Custom 3"])).toBe("Custom 2");
  });
});
