/**
 * Automatic's Like show_graph draws PsyNeuLink's show_graph exactly (#987):
 * the same rows, each in the same left-to-right order, with Keep inputs on
 * the bottom and outputs on top at its default.
 *
 * On the bidirectional Stroop it once drew RESPONSE alone on a top row and
 * the hidden layers and TASK DEMAND on a row below, each row in reverse,
 * where show_graph draws all four on one row (#860's loop rows, now Standard's
 * alone). The models here are Library models (the pinned copies in
 * backend/reference_models): the three with that loop, and two without.
 */
import { mutatingTest as test, expect, closePalette, layoutStyleControl, layoutSwitchFrom } from "./test-base";
import type { Response } from "@playwright/test";
import { Graphviz } from "@hpcc-js/wasm-graphviz";
import { placementFromGraphviz } from "../src/utils/showGraphLayout";
import { loaded, openModel, settledBoxes } from "./showGraphViews";

const MODELS = [
  "reference_models/Cohen_Huston1994.py",
  "reference_models/Cohen_Huston1994_horse_race.py",
  "reference_models/Botvinick_conflict_monitoring_model.py",
  "reference_models/Kalanthroff_PCTC_2018.py",
  "reference_models/GilzenratModel.py",
];

type Centre = { x: number; y: number; h: number };

/** Rows top to bottom, each left to right: two boxes share a row when their centres are within a quarter of their two heights. */
function rows(at: Map<string, Centre>): string[][] {
  const out: { y: number; h: number; ids: string[] }[] = [];
  for (const [id, c] of [...at].sort((a, b) => a[1].y - b[1].y)) {
    const row = out.find((r) => Math.abs(r.y - c.y) < (r.h + c.h) / 4);
    if (row) row.ids.push(id);
    else out.push({ y: c.y, h: c.h, ids: [id] });
  }
  return out.map((r) => r.ids.sort((a, b) => at.get(a)!.x - at.get(b)!.x));
}

test.beforeEach(async ({ page }) => {
  // The suite keeps Layered and io-rows off (test-base); this is about the defaults.
  await page.addInitScript(() => localStorage.removeItem("psyneuview.graph.layoutDefault"));
  await page.addInitScript(() => localStorage.removeItem("psyneuview.graph.ioRows"));
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/");
  await closePalette(page);
});

test("Like show_graph has show_graph's rows and order on Library models", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(5 * 60_000);
  const gv = await Graphviz.load();
  const dots: string[] = [];
  const pending: Promise<void>[] = [];
  page.on("response", (r: Response) => {
    if (!r.url().includes("/api/model/show-graph") || !r.ok()) return;
    pending.push(r.json().then((b: { dot?: string }) => void (b.dot && dots.push(b.dot))).catch(() => {}));
  });
  const layout = layoutStyleControl(page);

  for (const model of MODELS) {
    const from = dots.length;
    await openModel(page, model);
    // A model that ships a layout opens on it: switch to Automatic.
    const custom = layoutSwitchFrom(page, "custom");
    if (await custom.isVisible().catch(() => false)) await Promise.all([loaded(page), custom.click()]);
    if ((await layout.inputValue()) !== "showgraph") await layout.selectOption("showgraph");
    await expect(page.locator(".react-flow__edge path.pnv-edge-showgraph").first()).toBeAttached({ timeout: 30000 });
    await expect.poll(() => dots.length, { timeout: 30000 }).toBeGreaterThan(from);
    await Promise.all(pending);
    const drawn = await settledBoxes(page);

    // show_graph's own picture: the description fetched, laid out by Graphviz untouched.
    const theirs = placementFromGraphviz(JSON.parse(gv.layout(dots[dots.length - 1], "json", "dot")), "").nodes;
    const nameOf = (id: string) => (theirs.has(id) ? id : id.replace(/-\d+$/, ""));
    const ours = new Map<string, Centre>();
    for (const [id, b] of drawn) {
      const name = nameOf(id);
      if (theirs.has(name)) ours.set(name, { x: b.x + b.w / 2, y: b.y + b.h / 2, h: b.h });
    }
    const sg = new Map<string, Centre>();
    for (const [name, b] of theirs) if (ours.has(name)) sg.set(name, { x: b.x, y: b.y, h: b.h });
    expect(ours.size, `${model}: nodes matched with show_graph`).toBeGreaterThanOrEqual(5);
    console.log(`${model}\n  show_graph: ${JSON.stringify(rows(sg))}\n  canvas:     ${JSON.stringify(rows(ours))}`);
    expect(rows(ours), `${model}: rows and order`).toEqual(rows(sg));
  }
});
