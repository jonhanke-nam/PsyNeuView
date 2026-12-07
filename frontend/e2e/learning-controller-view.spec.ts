/**
 * The canvas follows the show_graph tab's Learning and Controller choices (#527).
 *
 * One value each, for both views: the show_graph tab's boxes and Advanced
 * Graph View Options change the same setting. With Learning off the canvas
 * leaves out a learning pathway's parts as show_graph does, so both draw the
 * same nodes; on, both draw the learning mechanisms. Learning starts hidden
 * and the controller shown, as show_graph starts. With the Controller off
 * the canvas leaves out the composition's controller and its objective
 * mechanism. Whatever is hidden, a one-line notice above the canvas says so,
 * with a button that shows it again (design principle 3). A custom layout
 * keeps the places of the nodes it still shows, and gets the hidden ones
 * back where they were.
 *
 * The node sets come from show_graph's own description (format "dot", which
 * needs no Graphviz program on the server), laid out by the page's Graphviz.
 */
import type { Page, Request } from "@playwright/test";
import { Graphviz } from "@hpcc-js/wasm-graphviz";
import path from "path";
import { mutatingTest as test, expect, closePalette } from "./test-base";
import { BACKEND_DIR, openModel, settledBoxes } from "./showGraphViews";
import { placementFromGraphviz } from "../src/utils/showGraphLayout";

test.use({ viewport: { width: 1500, height: 950 } });

const TD = "reference_models/MontagueDayanSejnowski96.py";
const STROOP_CONTROL = "demos/stroop_with_control.py";
const LEARNING_PARTS = [
  "TARGET for Action Selection",
  "PredictionError",
  "Learning Mechanism for MappingProjection from SAMPLE[RESULT] to Action Selection[InputPort-0]",
];

/** The canvas's nodes (not the learned projections' diamonds), by id. */
async function canvasNodes(page: Page): Promise<string[]> {
  return [...(await settledBoxes(page)).keys()].sort();
}

/** Where each canvas node sits, in flow units (its transform), by id. */
async function places(page: Page): Promise<Record<string, string>> {
  const pairs = await page
    .getByTestId("graph-canvas")
    .locator(".react-flow__node-mechanismNode")
    .evaluateAll((els) => els.map((el) => [el.getAttribute("data-id") ?? "", (el as HTMLElement).style.transform] as const));
  return Object.fromEntries(pairs);
}

/** show_graph's nodes with these options, its learned projections' diamonds left out. */
async function showGraphNodes(page: Page, gv: Graphviz, composition: string, model: string, options: { show_learning: boolean; show_controller: boolean }) {
  const resp = await page.request.post("/api/model/show-graph", {
    data: {
      file_path: path.join(BACKEND_DIR, model),
      composition_name: composition,
      options: { ...options, show_cim: false, show_nested: "nested" },
      format: "dot",
    },
  });
  expect(resp.ok(), "show_graph's description").toBe(true);
  const { dot } = (await resp.json()) as { dot: string };
  const placed = placementFromGraphviz(JSON.parse(gv.layout(dot, "json", "dot")), "");
  return [...placed.nodes].filter(([, n]) => n.shape !== "diamond").map(([name]) => name).sort();
}

/** The show_graph tab's own requests for its picture (not the layout's descriptions). */
function pictureRequests(page: Page): Request[] {
  const seen: Request[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/model/show-graph") && r.method() === "POST" && !(r.postData() ?? "").includes('"format":"dot"')) seen.push(r);
  });
  return seen;
}

const optionsOf = (r: Request) => (r.postDataJSON() as { options: Record<string, boolean>; composition_name: string });

/** Open the show_graph tab, and wait for its picture's request. */
async function openShowGraphTab(page: Page, requests: Request[]) {
  const before = requests.length;
  await page.getByTestId("tab-show_graph").click();
  await expect.poll(() => requests.length, { timeout: 30_000 }).toBeGreaterThan(before);
}

/** Click something that reloads the model, and wait for the graph to settle. */
async function reloading(page: Page, click: () => Promise<void>) {
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/model/load") && r.request().method() === "POST" && r.ok(), { timeout: 60_000 }),
    click(),
  ]);
  await settledBoxes(page);
}

async function viewOption(page: Page, testId: string): Promise<boolean> {
  await page.getByTestId("graph-view-options-button").click();
  const checked = await page.getByTestId(testId).isChecked();
  await page.keyboard.press("Escape");
  return checked;
}

test.describe("the canvas follows show_graph's Learning and Controller (#527)", { tag: "@ci" }, () => {
  test("TD Learning: one Learning choice, the same nodes in both views, and a notice when hidden", async ({ page }) => {
    test.setTimeout(180_000);
    const gv = await Graphviz.load();
    const requests = pictureRequests(page);
    await page.goto("/");
    await closePalette(page);
    await openModel(page, TD);

    // Learning starts hidden, as show_graph starts: the same nodes in both views.
    await openShowGraphTab(page, requests);
    await expect(page.getByTestId("show-graph-option-show_learning")).not.toBeChecked();
    const first = optionsOf(requests[requests.length - 1]);
    expect(first.options.show_learning, "the tab asks show_graph without learning").toBe(false);
    const composition = first.composition_name;
    const withoutLearning = await showGraphNodes(page, gv, composition, TD, { show_learning: false, show_controller: true });
    expect(withoutLearning).toEqual(["Action Selection", "SAMPLE"]);
    expect(await canvasNodes(page), "learning off: the canvas draws show_graph's nodes").toEqual(withoutLearning);
    await expect(page.locator(".react-flow__node-learnedProjectionNode")).toHaveCount(0);
    expect(await viewOption(page, "graph-view-option-learning"), "the same value in Advanced Graph View Options").toBe(false);
    // Said in one line, with the way back.
    await expect(page.getByTestId("hidden-parts-message")).toHaveText("Hidden on the graph, as in show_graph: learning parts (3 nodes).");
    const plainPlaces = await places(page);

    // Learning on from the show_graph tab: the canvas follows, and both draw the learning mechanisms.
    let asked = requests.length;
    await reloading(page, () => page.getByTestId("show-graph-option-show_learning").click());
    await expect.poll(() => requests.length).toBeGreaterThan(asked);
    expect(optionsOf(requests[requests.length - 1]).options.show_learning, "the tab asks with learning").toBe(true);
    const withLearning = await showGraphNodes(page, gv, composition, TD, { show_learning: true, show_controller: true });
    for (const part of LEARNING_PARTS) expect(withLearning, `show_graph draws ${part}`).toContain(part);
    expect(await canvasNodes(page), "learning on: the canvas draws show_graph's nodes").toEqual(withLearning);
    await expect(page.getByTestId("hidden-parts-notice")).toHaveCount(0);
    // The custom layout keeps the places of the nodes it showed already.
    const learningPlaces = await places(page);
    for (const id of withoutLearning) expect(learningPlaces[id], `${id} stays put`).toBe(plainPlaces[id]);

    // Off again from Advanced Graph View Options: the show_graph tab follows.
    asked = requests.length;
    await page.getByTestId("graph-view-options-button").click();
    await reloading(page, () => page.getByTestId("graph-view-option-learning").click());
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("show-graph-option-show_learning")).not.toBeChecked();
    await expect.poll(() => requests.length).toBeGreaterThan(asked);
    expect(optionsOf(requests[requests.length - 1]).options.show_learning).toBe(false);
    expect(await canvasNodes(page)).toEqual(withoutLearning);

    // Show learning, from the notice: the learning parts come back where they were.
    await reloading(page, () => page.getByTestId("hidden-parts-show-learning").click());
    await expect(page.getByTestId("hidden-parts-notice")).toHaveCount(0);
    await expect(page.getByTestId("show-graph-option-show_learning")).toBeChecked();
    expect(await canvasNodes(page)).toEqual(withLearning);
    const back = await places(page);
    for (const id of withLearning) expect(back[id], `${id} back where it was`).toBe(learningPlaces[id]);
  });

  test("a model with a controller: one Controller choice, the same nodes in both views", async ({ page }) => {
    test.setTimeout(180_000);
    const gv = await Graphviz.load();
    const requests = pictureRequests(page);
    await page.goto("/");
    await closePalette(page);
    await openModel(page, STROOP_CONTROL);
    await openShowGraphTab(page, requests);
    await expect(page.getByTestId("show-graph-option-show_controller")).toBeChecked();
    const composition = optionsOf(requests[requests.length - 1]).composition_name;
    expect(await canvasNodes(page)).toEqual(expect.arrayContaining(["CONTROL", "Conflict Monitor"]));

    // Controller off from Advanced Graph View Options: the show_graph tab follows.
    await page.getByTestId("graph-view-options-button").click();
    const asked = requests.length;
    await reloading(page, () => page.getByTestId("graph-view-option-controller").click());
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("show-graph-option-show_controller")).not.toBeChecked();
    await expect.poll(() => requests.length).toBeGreaterThan(asked);
    expect(optionsOf(requests[requests.length - 1]).options.show_controller).toBe(false);
    const without = await showGraphNodes(page, gv, composition, STROOP_CONTROL, { show_learning: true, show_controller: false });
    expect(without).not.toContain("CONTROL");
    expect(without).not.toContain("Conflict Monitor");
    expect(await canvasNodes(page), "controller off: the canvas draws show_graph's nodes").toEqual(without);
    await expect(page.getByTestId("hidden-parts-message")).toHaveText("Hidden on the graph, as in show_graph: the controller (2 nodes).");

    await reloading(page, () => page.getByTestId("hidden-parts-show-controller").click());
    await expect(page.getByTestId("hidden-parts-notice")).toHaveCount(0);
    expect(await canvasNodes(page)).toEqual(expect.arrayContaining(["CONTROL", "Conflict Monitor"]));
  });
});
