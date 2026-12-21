/**
 * Your own automatic styles (#914): recipes that start from Standard's
 * values, chosen per model or as the default, and applied by the layout.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

// Node has no localStorage; a small stand-in, there before the stores load.
vi.hoisted(() => {
  const data = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  };
});
import {
  STANDARD_RECIPE,
  cleanStyle,
  notForBase,
  styleNameProblem,
  useUserLayoutStylesStore,
  type UserLayoutStyle,
} from "./userLayoutStylesStore";
import { useGraphLayoutDefaultStore } from "./graphLayoutDefaultStore";
import { useGraphSettings } from "./graphSettingsStore";
import { applyModelLayoutChoice, layoutChoiceFor, setModelStyle, setModelUserStyle } from "@/utils/modelLayoutChoice";
import { laidOut } from "@/utils/__fixtures__/referenceGraphs";

const style = (over: Partial<UserLayoutStyle> = {}): UserLayoutStyle => ({ id: "wide", name: "Wide", ...STANDARD_RECIPE, ...over });
const MODEL = "/models/horse_race.py";

beforeEach(() => {
  localStorage.clear();
  useUserLayoutStylesStore.setState({ styles: [], modelStyle: null, modelBuiltIn: null, active: null });
  useGraphLayoutDefaultStore.setState({ style: "layered", userStyle: null });
});

describe("a style's settings", () => {
  it("start from Standard's, and are cleaned when read", () => {
    expect(STANDARD_RECIPE).toMatchObject({ basedOn: "layered", direction: "BT", ioRows: true, loopRows: true, lines: null });
    expect(cleanStyle({ id: "x", name: " Mine ", rowGap: 5000, basedOn: "spiral", lines: "zigzag" })).toEqual({
      ...STANDARD_RECIPE,
      id: "x",
      name: "Mine",
      rowGap: 400,
    });
    expect(cleanStyle({ name: "no id" })).toBeNull();
  });

  it("grey out what doesn't apply to the base style, with the reason", () => {
    expect(notForBase("rowGap", "layered")).toBeNull();
    expect(notForBase("direction", "radial")).toMatch(/^Radial arranges nodes in rings/);
    expect(notForBase("ioRows", "force")).toMatch(/^Force/);
  });

  it("need a name of their own", () => {
    expect(styleNameProblem("", [])).toBe("Give it a name");
    expect(styleNameProblem("standard", [])).toMatch(/built-in/);
    expect(styleNameProblem("wide", ["Wide"])).toMatch(/already/);
    expect(styleNameProblem("Tall", ["Wide"])).toBeNull();
  });
});

describe("choosing a style (#914)", () => {
  it("for one model, as the default, or saved with the model", () => {
    useUserLayoutStylesStore.getState().save(style({ direction: "LR" }));
    expect(JSON.parse(localStorage.getItem("psyneuview.graph.userLayoutStyles")!)).toHaveLength(1);

    setModelUserStyle(MODEL, "wide");
    expect(layoutChoiceFor(MODEL)).toMatchObject({ style: "layered", direction: "LR", recipe: { id: "wide" } });
    expect(useUserLayoutStylesStore.getState().active?.id).toBe("wide");
    expect(useGraphSettings.getState().direction).toBe("LR");

    // A built-in picked afterwards replaces it, for that model only.
    setModelStyle(MODEL, "layered");
    expect(layoutChoiceFor(MODEL).recipe).toBeNull();
    expect(useUserLayoutStylesStore.getState().active).toBeNull();

    // Saved with another model: it arranges that model, unless a style was picked for it.
    const other = "/models/shared.py";
    useUserLayoutStylesStore.getState().setModelStyle(other, style({ id: "theirs", name: "Theirs" }));
    expect(layoutChoiceFor(other).recipe?.id).toBe("theirs");

    // As the default for every other model.
    useGraphLayoutDefaultStore.getState().setUserStyle("wide", "layered");
    expect(layoutChoiceFor("/models/new.py").recipe?.id).toBe("wide");
  });

  it("a built-in style the model's layout names arranges it, unless one was picked (#913, EGO)", () => {
    const ego = "/models/Giallanza2024_ego_study2.py";
    useUserLayoutStylesStore.getState().setModelBuiltIn(ego, "showgraph");
    expect(layoutChoiceFor(ego)).toMatchObject({ style: "showgraph", direction: "BT", recipe: null });
    // Only that model; every other one has Settings' default.
    expect(layoutChoiceFor("/models/other.py").style).toBe("layered");
    // A style picked for it here wins.
    setModelStyle(ego, "radial");
    expect(layoutChoiceFor(ego).style).toBe("radial");
  });

  it("the layout uses its numbers: wider rows make a taller graph", () => {
    const height = () => {
      const ys = laidOut("stroop_reference_basic", "layered").filter((n) => n.type === "mechanismNode").map((n) => n.position.y);
      return Math.max(...ys) - Math.min(...ys);
    };
    const standard = height();
    useUserLayoutStylesStore.getState().save(style({ rowGap: 300 }));
    setModelUserStyle(MODEL, "wide");
    applyModelLayoutChoice(MODEL);
    expect(height()).toBeGreaterThan(standard * 1.3);
  });
});
