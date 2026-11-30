/**
 * Folding and unfolding a composition redraws the graph without loading the
 * model (#467), and draws it exactly as a load would.
 *
 * A fold used to send /api/model/load and wait 3–4 s for EGO. Now the page
 * redraws from the description the last load sent for the view (a flattened
 * load brings the nested one too), after a quick check that the file is
 * unchanged. Each test opens EGO, folds and unfolds EM that way and checks
 * no model load ran; then does the same again the old way, with the quick
 * check refused so each press loads the model, and compares the graphs after
 * each step: every node where it was and its size, every edge with the same
 * course, and the layout Auto or Custom.
 *
 *  - from the flattened view (the default), in the Like show_graph layout;
 *  - from the PyTorch view, in the Layered layout;
 *  - in the nested view, in a Custom layout with a node moved and saved.
 */
import { mutatingTest as test, expect, closePalette, fitGraph } from "./test-base";
import type { Page } from "@playwright/test";
import path from "path";
import { fileURLToPath } from "url";
import { installProbes, startClock, waitGraph } from "./perf";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EGO = path.resolve(__dirname, "..", "..", "backend", "reference_models", "Giallanza2024_ego_study2.py");

const canvas = (page: Page) => page.getByTestId("graph-canvas");
const viewMenu = (page: Page) =>
  page.locator("select").filter({ has: page.locator("option", { hasText: "Flatten (all compositions)" }) }).first();
const layoutMenu = (page: Page) => page.locator('select:has(option[value="showgraph"])').first();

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
  await page.getByRole("button", { name: /Open/ }).first().click();
  await page.getByRole("button", { name: "Open from path…" }).click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(EGO);
  await startClock(page);
  await prompt.press("Enter");
  await expect(canvas(page).locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  await settle(page);
}

async function choose(page: Page, menu: ReturnType<typeof viewMenu>, value: string) {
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

/** Refuse the quick check, so every fold falls back to loading the model: the old way. */
async function foldWithLoads(page: Page) {
  await page.route("**/api/model/redraw-check", (route) => route.fulfill({ status: 503, body: "{}" }));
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
    const status = [...document.querySelectorAll("button")].map((b) => b.textContent ?? "").find((t) => /^Layout: /.test(t)) ?? "";
    return { nodes, edges, status };
  });
}

const em = (page: Page) => canvas(page).locator('.react-flow__node-mechanismNode[data-id="EM"]');

type Drawn = Awaited<ReturnType<typeof drawn>>;

/**
 * Open EGO, set it up, then fold EM and unfold it: the graph before, folded
 * and open again, and the model loads the presses made. With `withLoads`,
 * each press loads the model, as before #467.
 */
async function foldAndUnfold(page: Page, setUp: (page: Page) => Promise<void>, withLoads: boolean) {
  await openEgo(page);
  await setUp(page);
  if (withLoads) await foldWithLoads(page);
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

/** Fold and unfold both ways; each graph the same, and only the old way loads. */
async function sameAsWithLoads(page: Page, setUp: (page: Page) => Promise<void>) {
  const now = await foldAndUnfold(page, setUp, false);
  expect(now.loads, "folding and unfolding loaded the model").toEqual([]);
  const old = await foldAndUnfold(page, setUp, true);
  expect(old.loads.length, "the old way loads the model for each press").toBe(2);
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

test.describe("fold and unfold without reloading the model (#467)", { tag: "@ci" }, () => {
  test.setTimeout(300_000);

  test("from the flattened view, Like show_graph: no model load, and each graph as a load draws it", async ({ page }) => {
    await sameAsWithLoads(page, async (page) => {
      await expect(viewMenu(page)).toHaveValue("__flat__");
      await choose(page, layoutMenu(page), "showgraph");
    });
  });

  test("from the PyTorch view, Layered: no model load, and each graph as a load draws it", async ({ page }) => {
    await sameAsWithLoads(page, async (page) => {
      await choose(page, layoutMenu(page), "layered");
      await choose(page, viewMenu(page), await optionValue(page, "pytorch"));
    });
  });

  test("in the nested view, a Custom layout with a node moved: no model load, and each graph as a load draws it", async ({ page }) => {
    const nestedWithEmOpen = async (page: Page) => {
      await choose(page, layoutMenu(page), "layered");
      await choose(page, viewMenu(page), await optionValue(page, "nested"));
      // EM opens folded in the nested view (#395).
      if (await canvas(page).getByRole("button", { name: "Expand composition EM", exact: true }).isVisible().catch(() => false)) {
        await press(page, "Expand composition EM");
      }
    };
    const toggle = page.getByRole("button", { name: /^Layout: (Auto|Custom)$/ });
    // First make the layout Custom and move PREDICTION; its place is saved,
    // so each time through below opens that way.
    await openEgo(page);
    await nestedWithEmOpen(page);
    if ((await toggle.textContent())?.includes("Auto")) {
      await startClock(page);
      await toggle.click();
      await settle(page);
    }
    await expect(toggle).toHaveText("Layout: Custom");
    await fitGraph(page);
    const box = (await canvas(page).locator('.react-flow__node[data-id="PREDICTION"]').boundingBox())!;
    const [gx, gy] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(gx, gy);
    await page.mouse.down();
    await page.mouse.move(gx + 40, gy + 20, { steps: 4 });
    const saved = page.waitForResponse((r) => r.url().includes("/api/model/save-layout"), { timeout: 15_000 });
    await page.mouse.move(gx + 80, gy + 40, { steps: 4 });
    await page.mouse.up();
    await saved;
    await startClock(page);
    await settle(page);

    await sameAsWithLoads(page, async (page) => {
      await nestedWithEmOpen(page);
      await expect(toggle).toHaveText("Layout: Custom");
    });
  });
});
