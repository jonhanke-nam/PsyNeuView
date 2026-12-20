/**
 * The model worker's kept answers never change what the page draws (#468).
 *
 * Folding and unfolding a composition loads the model in another view, and
 * the worker answers from what it kept for that content. Each test opens
 * EGO, folds and unfolds EM that way; then does the same again with every
 * model load asking for a fresh build (the X-PsyNeuView-Fresh header, #473),
 * and compares the graphs after each step: every node where it was and its
 * size, every edge with the same course, and the layout Auto or Custom.
 * (Adapted from the fold check on the #467 branch, whose "old way" refused
 * that branch's quick redraw check instead.)
 *
 *  - from the flattened view (the default), in the Like show_graph layout;
 *  - from the PyTorch view, in the Layered layout;
 *  - in the nested view, in a Custom layout with a node moved and saved.
 */
import { mutatingTest as test, expect, closePalette, fitGraph, layoutToggle, layoutStyleControl } from "./test-base";
import type { Page } from "@playwright/test";
import { copyFileSync, existsSync, mkdtempSync, readFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";
import { installProbes, startClock, waitGraph } from "./perf";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REFERENCE = path.resolve(__dirname, "..", "..", "backend", "reference_models");
const EGO_NAME = "Giallanza2024_ego_study2";

/**
 * A copy of EGO and its layout files in a folder of the test's own: moving a
 * node saves the layout beside the model, and the bundled one must stay as
 * it is (as composition-frame-undo.spec.ts does).
 */
function egoCopy(): { model: string; layout: string } {
  const dir = mkdtempSync(path.join(tmpdir(), "fold-fresh-"));
  for (const ext of [".py", ".pnlview.json", ".psyneuview.json"]) {
    const from = path.join(REFERENCE, EGO_NAME + ext);
    if (existsSync(from)) copyFileSync(from, path.join(dir, EGO_NAME + ext));
  }
  return { model: path.join(dir, `${EGO_NAME}.py`), layout: path.join(dir, `${EGO_NAME}.pnlview.json`) };
}
let EGO = egoCopy();

const canvas = (page: Page) => page.getByTestId("graph-canvas");
const viewMenu = (page: Page) =>
  page.locator("select").filter({ has: page.locator("option", { hasText: "Nested (all compositions)" }) }).first();
const layoutMenu = (page: Page) => layoutStyleControl(page);

/** Every model load the page sends, counted from the start of the test. */
function countLoads(page: Page) {
  const loads: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/model/load")) loads.push(r.url());
  });
  return loads;
}

/** Wait for the canvas to settle after whatever was just started. */
async function settle(page: Page) {
  await waitGraph(page, { needChange: false, quietMs: 600 });
}

async function openEgo(page: Page) {
  await installProbes(page);
  await page.goto("/");
  await closePalette(page);
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(EGO.model);
  await startClock(page);
  await prompt.press("Enter");
  await expect(canvas(page).locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  await settle(page);
}

async function choose(page: Page, menu: { selectOption: (value: string) => Promise<unknown> }, value: string) {
  await startClock(page);
  await menu.selectOption(value);
  await settle(page);
}

/** Press a frame button and wait for the graph to settle. */
async function press(page: Page, label: string) {
  const button = canvas(page).getByRole("button", { name: label, exact: true }).first();
  await expect(button).toBeVisible({ timeout: 30_000 });
  await fitGraph(page);
  await startClock(page);
  await button.click();
  await settle(page);
}

/** Every model load from here on asks the worker for a fresh build (#473). */
async function loadFresh(page: Page) {
  await page.route("**/api/model/load", (route) =>
    route.continue({ headers: { ...route.request().headers(), "x-psyneuview-fresh": "1" } }),
  );
}

/** The graph on the canvas: each node's place and size, each edge's course. */
async function drawn(page: Page) {
  return canvas(page).evaluate((c) => {
    const nodes: Record<string, string> = {};
    for (const n of c.querySelectorAll<HTMLElement>(".react-flow__node")) {
      nodes[n.getAttribute("data-id") ?? ""] = `${n.style.transform} ${n.offsetWidth}x${n.offsetHeight}`;
    }
    const edges: Record<string, string> = {};
    for (const e of c.querySelectorAll<SVGGElement>(".react-flow__edge")) {
      const d = e.querySelector("path.react-flow__edge-path, path[data-ends]")?.getAttribute("d") ?? "";
      // Rounded to a tenth of a pixel: the same course, written alike.
      edges[e.getAttribute("data-id") ?? ""] = d.replace(/-?\d+\.\d+/g, (x) => Number(x).toFixed(1));
    }
    const status = document.querySelector('[data-testid="layout-switch"]')?.getAttribute("data-mode") ?? "";
    return { nodes, edges, status };
  });
}

const em = (page: Page) => canvas(page).locator('.react-flow__node-mechanismNode[data-id="EM"]');

type Drawn = Awaited<ReturnType<typeof drawn>>;

/**
 * Open EGO, set it up, then fold EM and unfold it: the graph before, folded
 * and open again, and the model loads the presses made. With `fresh`, every
 * load (the open included) asks for a fresh build.
 */
async function foldAndUnfold(page: Page, setUp: (page: Page) => Promise<void>, fresh: boolean) {
  if (fresh) await loadFresh(page);
  await openEgo(page);
  await setUp(page);
  const loads = countLoads(page);
  const before = await drawn(page);
  await press(page, "Collapse composition EM");
  await expect(em(page)).toBeVisible();
  const folded = await drawn(page);
  await press(page, "Expand composition EM");
  await expect(em(page)).toHaveCount(0);
  const open = await drawn(page);
  return { before, folded, open, loads: [...loads] };
}

/** Fold and unfold from kept answers, then with fresh builds; each graph the same. */
async function sameAsFresh(page: Page, setUp: (page: Page) => Promise<void>) {
  const now = await foldAndUnfold(page, setUp, false);
  const old = await foldAndUnfold(page, setUp, true);
  expect(old.loads.length, "each press loads the model").toBe(now.loads.length);
  const graphs = (r: typeof now): Record<string, Drawn> => ({ before: r.before, folded: r.folded, open: r.open });
  expect(graphs(now)).toEqual(graphs(old));
}

async function optionValue(page: Page, which: "nested" | "pytorch"): Promise<string> {
  const value = await viewMenu(page).evaluate((el, which) => {
    const opts = [...(el as HTMLSelectElement).options];
    const o = which === "pytorch"
      ? opts.find((x) => /PyTorch/.test(x.text) && !x.disabled)
      : opts.find((x) => x.value !== "__flat__" && !/PyTorch/.test(x.text));
    return o?.value;
  }, which);
  expect(value, `EGO has a ${which} view`).toBeTruthy();
  return value!;
}

test.describe("folding draws the same from kept answers as from fresh builds (#468, #473)", { tag: "@ci" }, () => {
  test.setTimeout(300_000);
  test.beforeEach(() => {
    EGO = egoCopy();
  });

  test("from the flattened view, Like show_graph: each graph as a fresh build draws it", async ({ page }) => {
    await sameAsFresh(page, async (page) => {
      await expect(viewMenu(page)).toHaveValue("__flat__");
      await choose(page, layoutMenu(page), "showgraph");
    });
  });

  test("from the PyTorch view, Layered: each graph as a fresh build draws it", async ({ page }) => {
    await sameAsFresh(page, async (page) => {
      await choose(page, layoutMenu(page), "layered");
      await choose(page, viewMenu(page), await optionValue(page, "pytorch"));
    });
  });

  // Parked until #503: a fresh load drew the moved node (PREDICTION) about
  // 25 px from its saved place, because the drop had left it on another
  // node and opening nudged it clear. #504 moves a dropped node clear as it
  // lands and saves it there, so both passes draw it where the file says.
  test("in the nested view, a Custom layout with a node moved: each graph as a fresh build draws it", async ({ page }) => {
    const nestedWithEmOpen = async (page: Page) => {
      await choose(page, layoutMenu(page), "layered");
      await choose(page, viewMenu(page), await optionValue(page, "nested"));
      // EM opens folded in the nested view (#395). Wait for its button, folded
      // or open, before asking which: a look the moment the view's load
      // answered found neither, so EM stayed folded (#920).
      const emButton = canvas(page).getByRole("button", { name: /^(Expand|Collapse) composition EM$/ }).first();
      await expect(emButton).toBeVisible({ timeout: 30_000 });
      if ((await emButton.getAttribute("aria-label")) === "Expand composition EM") {
        await press(page, "Expand composition EM");
      }
    };
    const toggle = layoutToggle(page);
    // First make the layout Custom and move PREDICTION; its place is saved,
    // so each time through below opens that way.
    await openEgo(page);
    await nestedWithEmOpen(page);
    if ((await page.getByTestId("layout-switch").getAttribute("data-mode")) === "auto") {
      await startClock(page);
      await toggle.click();
      await settle(page);
    }
    await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-mode", "custom");
    await fitGraph(page);
    const box = (await canvas(page).locator('.react-flow__node[data-id="PREDICTION"]').boundingBox())!;
    const [gx, gy] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(gx, gy);
    await page.mouse.down();
    await page.mouse.move(gx + 40, gy + 20, { steps: 4 });
    await page.mouse.move(gx + 80, gy + 40, { steps: 4 });
    await page.mouse.up();
    // Saves go on during the drag and after the drop, and a reply can land
    // after the drop's: wait for the saved layout to stop changing, so both
    // passes below open the node where it was dropped.
    const layoutNow = () => (existsSync(EGO.layout) ? readFileSync(EGO.layout, "utf8") : "");
    await expect
      .poll(
        async () => {
          const before = layoutNow();
          await page.waitForTimeout(750);
          return before.includes("PREDICTION") && before === layoutNow();
        },
        { timeout: 20_000, intervals: [0] },
      )
      .toBe(true);
    await startClock(page);
    await settle(page);

    await sameAsFresh(page, async (page) => {
      await nestedWithEmOpen(page);
      await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-mode", "custom");
    });
  });
});
