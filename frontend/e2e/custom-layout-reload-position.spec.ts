/**
 * A node moved in a Custom layout opens exactly where it was saved (#503).
 *
 * In the nested view of EGO, with EM open and the layout Custom, the test
 * moves PREDICTION partly onto CONTEXT [NORMALIZED], waits for the layout
 * file to stop changing, then opens the model again in a new page and checks
 * PREDICTION is drawn where its layout file puts it, within a pixel.
 *
 * It used to open 25 px away: a drop that left two nodes overlapping was
 * saved overlapping, and opening a saved layout nudges overlapping nodes
 * apart (#420). Now the dropped node moves just clear as it lands, the node
 * it landed on stays where it was, and the drop is saved as drawn.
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

/** A copy of EGO and its layout files: moving a node saves the layout beside the model. */
function egoCopy(): { model: string; layout: string } {
  const dir = mkdtempSync(path.join(tmpdir(), "custom-reload-"));
  for (const ext of [".py", ".pnlview.json", ".psyneuview.json"]) {
    const from = path.join(REFERENCE, EGO_NAME + ext);
    if (existsSync(from)) copyFileSync(from, path.join(dir, EGO_NAME + ext));
  }
  return { model: path.join(dir, `${EGO_NAME}.py`), layout: path.join(dir, `${EGO_NAME}.pnlview.json`) };
}

const canvas = (page: Page) => page.getByTestId("graph-canvas");
const viewMenu = (page: Page) =>
  page.locator("select").filter({ has: page.locator("option", { hasText: "Nested (all compositions)" }) }).first();
const layoutMenu = (page: Page) => layoutStyleControl(page);
const toggle = (page: Page) => layoutToggle(page);
const prediction = (page: Page) => canvas(page).locator('.react-flow__node[data-id="PREDICTION"]');

async function settle(page: Page) {
  await waitGraph(page, { needChange: false, quietMs: 600 });
}

async function openEgo(page: Page, model: string) {
  await installProbes(page);
  await page.goto("/");
  await closePalette(page);
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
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

/** The nested view, with EM open (it opens folded there, #395). */
async function nestedWithEmOpen(page: Page) {
  const nested = await viewMenu(page).evaluate((el) =>
    [...(el as HTMLSelectElement).options].find((o) => o.value !== "__flat__" && !/PyTorch/.test(o.text))?.value,
  );
  expect(nested, "EGO has a nested view").toBeTruthy();
  await choose(page, viewMenu(page), nested!);
  const expand = canvas(page).getByRole("button", { name: "Expand composition EM", exact: true });
  if (await expand.isVisible().catch(() => false)) {
    await fitGraph(page);
    await startClock(page);
    await expand.click();
    await settle(page);
  }
}

/** A node's place on the canvas, in the graph's own units (its transform). */
async function placeOf(page: Page) {
  const t = await prediction(page).evaluate((n) => (n as HTMLElement).style.transform);
  const m = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(t);
  expect(m, `PREDICTION's transform ${t}`).toBeTruthy();
  return { x: Number(m![1]), y: Number(m![2]) };
}

test.describe("a Custom layout opens each node where it was saved (#503)", { tag: "@ci" }, () => {
  test.setTimeout(240_000);

  test("in the nested view, a moved node opens on a fresh load exactly where its layout file puts it", async ({ page, context }) => {
    const ego = egoCopy();
    await openEgo(page, ego.model);
    await choose(page, layoutMenu(page), "layered");
    await nestedWithEmOpen(page);
    if ((await page.getByTestId("layout-switch").getAttribute("data-mode")) === "auto") {
      await startClock(page);
      await toggle(page).click();
      await settle(page);
    }
    await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-mode", "custom");

    // Drop PREDICTION partly onto CONTEXT [NORMALIZED]: its top left corner
    // a third of the way across that node and halfway down.
    await fitGraph(page);
    const other = canvas(page).locator('.react-flow__node[data-id="CONTEXT [NORMALIZED]"]');
    const box = (await prediction(page).boundingBox())!;
    const under = (await other.boundingBox())!;
    const [dx, dy] = [under.x + under.width / 3 - box.x, under.y + under.height / 2 - box.y];
    const otherAt = () => other.evaluate((n) => (n as HTMLElement).style.transform);
    const otherBefore = await otherAt();
    const [gx, gy] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(gx, gy);
    await page.mouse.down();
    await page.mouse.move(gx + dx / 2, gy + dy / 2, { steps: 4 });
    await page.mouse.move(gx + dx, gy + dy, { steps: 4 });
    await page.mouse.up();
    // The two never stay overlapping (#420), beyond the few pixels a border takes.
    const [a, b] = [(await prediction(page).boundingBox())!, (await other.boundingBox())!];
    const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    expect(overlapX <= 4 || overlapY <= 4, `PREDICTION left on CONTEXT [NORMALIZED]: ${overlapX} x ${overlapY}`).toBe(true);
    // PREDICTION gave way: the node it landed on, which the user didn't touch, stayed.
    expect(await otherAt(), "CONTEXT [NORMALIZED] did not move").toBe(otherBefore);

    // Wait for the saved layout to stop changing.
    const layoutNow = () => (existsSync(ego.layout) ? readFileSync(ego.layout, "utf8") : "");
    const original = readFileSync(path.join(REFERENCE, `${EGO_NAME}.pnlview.json`), "utf8");
    await expect
      .poll(
        async () => {
          const before = layoutNow();
          await page.waitForTimeout(750);
          return before !== original && before === layoutNow();
        },
        { timeout: 20_000, intervals: [0] },
      )
      .toBe(true);
    const dropped = await placeOf(page);
    const saved = JSON.parse(layoutNow()).positions.prediction_layer as { x: number; y: number };
    expect(Math.abs(saved.x - dropped.x), "the drop is saved where it was drawn").toBeLessThanOrEqual(1);
    expect(Math.abs(saved.y - dropped.y), "the drop is saved where it was drawn").toBeLessThanOrEqual(1);

    // A fresh page: the model opened again, from nothing kept in the page.
    const fresh = await context.newPage();
    await page.close();
    await openEgo(fresh, ego.model);
    // It opens in the flattened view, which has no positions saved; the
    // nested view has, and is Custom.
    await nestedWithEmOpen(fresh);
    await expect(fresh.getByTestId("layout-switch")).toHaveAttribute("data-mode", "custom");
    const reopened = await placeOf(fresh);
    expect(Math.abs(reopened.x - saved.x), `x: drawn ${reopened.x}, saved ${saved.x}`).toBeLessThanOrEqual(1);
    expect(Math.abs(reopened.y - saved.y), `y: drawn ${reopened.y}, saved ${saved.y}`).toBeLessThanOrEqual(1);
  });
});
