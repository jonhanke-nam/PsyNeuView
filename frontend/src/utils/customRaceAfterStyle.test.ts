/**
 * Switching to Custom while a style's rebuild is out (#966): the late answer
 * never lands in Custom.
 *
 * Picking an automatic style switches to Automatic and rebuilds the graph. If
 * the user switches to Custom before that rebuild answers, the answer still
 * arrives. It is harmless: modelStore builds the graph with the mode and style
 * as they stand when the answer lands (not as they were when it was asked
 * for), the rebuilds take turns (editQueue.ts), and the built-in styles other
 * than show_graph's are laid out at once, in that build. The one layout that
 * lands later, show_graph's, leaves Custom alone since #952 (3fe4901c,
 * hooks/showGraphLateAnswer.test.ts). The server's replies here are held and
 * let go by hand, so the order is the test's.
 */
import { readFileSync } from "fs";
import path from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useModelStore } from "@/stores/modelStore";
import { useGraphSettings, type LayoutStyle } from "@/stores/graphSettingsStore";
import { referenceGraph } from "./__fixtures__/referenceGraphs";
import { chooseAutomaticStyle, switchLayoutMode } from "./customLayouts";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const NAME = "Kalanthroff_PCTC_2018";
const FILE = `/models/${NAME}.py`;
const model = referenceGraph(NAME);
const shipped = JSON.parse(readFileSync(path.join(HERE, `../../../backend/reference_models/${NAME}.pnlview.json`), "utf8"));

let held: (() => void)[] = [];
let holding = false;

function serve() {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const reply = { ok: true, status: 200, statusText: "", json: async () => ({ model, layout: shipped }), text: async () => "" };
    if (url.endsWith("/api/model/load") && holding) await new Promise<void>((r) => held.push(r));
    return reply;
  }));
}
/** Let the oldest held answer go, and wait until it is on the graph. */
async function letOneGo() {
  held.shift()!();
  await new Promise((r) => setTimeout(r, 5));
}
const letGo = () => {
  holding = false;
  for (const r of held.splice(0)) r();
};
const positions = () =>
  Object.fromEntries(
    useModelStore.getState().nodes.filter((n) => n.type === "mechanismNode").map((n) => [n.id, { ...n.position }]),
  );

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
    clear: () => kept.clear(),
  });
  held = [];
  holding = false;
  serve();
  useGraphSettings.setState({ flat: true, pytorch: false, layoutStyle: "layered", direction: "BT" });
  useModelStore.setState({ nodes: [], edges: [], autoLayout: true });
  useModelStore.getState().setFilePath(FILE);
  useModelStore.getState().setSource("x = 1\n");
  useModelStore.setState({ savedSource: "x = 1\n" });
  useModelStore.getState().markFreshOpen();
  useModelStore.getState().loadModelFromServer(model, shipped);
});

describe("switching to Custom while a style's rebuild is out (#966)", () => {
  it("opens in Custom on the shipped layout (the test's starting point)", () => {
    expect(useModelStore.getState().autoLayout).toBe(false);
  });

  for (const style of ["layered", "radial", "force"] as LayoutStyle[]) {
    it(`from Custom: pick ${style}, switch back to Custom before it answers; the custom layout stays`, async () => {
      const custom = positions();
      holding = true;
      const picked = chooseAutomaticStyle(style);
      await vi.waitFor(() => expect(held.length).toBe(1));
      expect(useModelStore.getState().autoLayout).toBe(true);
      const back = switchLayoutMode(false);
      // The style's answer lands first, while the switch to Custom's rebuild
      // is still out: the graph is already the custom layout.
      await letOneGo();
      expect(useModelStore.getState().autoLayout).toBe(false);
      expect(positions()).toEqual(custom);
      letGo();
      await Promise.all([picked, back]);
      expect(useModelStore.getState().autoLayout).toBe(false);
      expect(positions()).toEqual(custom);
    });

    it(`in Automatic: pick ${style}, switch to Custom before it answers; the custom layout is shown`, async () => {
      const custom = positions();
      await switchLayoutMode(true);
      expect(positions()).not.toEqual(custom);
      holding = true;
      const picked = chooseAutomaticStyle(style === "layered" ? "radial" : style);
      await vi.waitFor(() => expect(held.length).toBe(1));
      const back = switchLayoutMode(false);
      // The style's answer lands first, while the switch to Custom's rebuild
      // is still out: the graph is already the custom layout.
      await letOneGo();
      expect(useModelStore.getState().autoLayout).toBe(false);
      expect(positions()).toEqual(custom);
      letGo();
      await Promise.all([picked, back]);
      expect(useModelStore.getState().autoLayout).toBe(false);
      expect(positions()).toEqual(custom);
    });
  }
});
