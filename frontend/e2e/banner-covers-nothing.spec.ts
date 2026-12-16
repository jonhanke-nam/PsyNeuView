/**
 * The banner that says what to click never covers what there is to click
 * (#770): no node, clock or name, in every bundled model, for each kind of
 * thing put down; nor does the form a condition opens cover more than it must.
 * The models of the second test run only locally.
 * Not in CI: slow: the second test opens every bundled model (minutes); the first, @ci, the hardest.
 */
import type { Page } from "@playwright/test";
import { copyFileSync, mkdtempSync, readdirSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { mutatingTest as test, expect, fitGraph } from "./test-base";
import { openModel } from "./showGraphViews";

const HARDEST = ["demos/stroop_with_control.py", "demos/nested_compositions.py", "demos/ego_coffee_shop.py", "reference_models/Botvinick_conflict_monitoring_model.py"];
const ALL = ["demos", "reference_models"].flatMap((d) =>
  readdirSync(path.resolve("../backend", d)).filter((f) => f.endsWith(".py")).map((f) => `${d}/${f}`));

const banner = (page: Page) => page.getByTestId("place-component-hint");

/** Everything clickable or named that a box meets. Empty: nothing is hidden. */
const under = (page: Page, testId: string) =>
  page.evaluate((id) => {
    const b = document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
    const top = document.querySelector('[data-testid="graph-canvas-viewport"]')!.getBoundingClientRect().top; // above it, a node isn't drawn
    return [...document.querySelectorAll(".react-flow__node:not(.react-flow__node-compositionNode), [data-testid='schedule-mark'], [data-testid='composition-frame-name'], .react-flow__edgelabel-renderer > *")]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 1 && r.left < b.right && r.right > b.left && Math.max(r.top, top) < b.bottom && r.bottom > b.top;
      })
      .map((el) => (el as HTMLElement).innerText || el.getAttribute("data-id") || el.className);
  }, testId);

/** As far as it goes. */
async function zoomIn(page: Page, times: number) {
  const button = page.getByRole("button", { name: /^zoom in$/i });
  for (let i = 0; i < times && (await button.isEnabled()); i++) await button.click({ timeout: 2000 }).catch(() => {});
}

async function look(page: Page, models: string[]) {
  const wrong: string[] = [];
  const above: string[] = [];
  await page.addInitScript(() => localStorage.setItem("psyneuview.components.start", "open"));
  for (const model of models) {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "banner770-")), path.basename(model));
    copyFileSync(path.resolve("../backend", model), file);
    await page.goto("/");
    await openModel(page, file);
    await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 1500 }).catch(() => {});
    await fitGraph(page);
    for (const type of ["AfterNCalls", "MappingProjection", "Logistic", "TransferMechanism"]) {
      await page.getByPlaceholder("Search components…").fill(type);
      await page.getByTestId("palette-sidebar").locator(`[data-testid="palette-item"][data-type="${type}"]`).first().click();
      await expect(banner(page)).toBeVisible();
      const hidden = await under(page, "place-component-hint");
      if (hidden.length) wrong.push(`${model}, ${type}: ${hidden.join(", ")}`);
      if ((await banner(page).getAttribute("data-place")) === "above") above.push(`${model}, ${type}`);
      // Zoomed and moved under it, it moves out of the way.
      if (type === "AfterNCalls") {
        await zoomIn(page, 2);
        await expect.poll(() => under(page, "place-component-hint"), { message: `${model}, zoomed` }).toEqual([]);
        await fitGraph(page);
        await expect.poll(() => under(page, "place-component-hint"), { message: `${model}, fitted again` }).toEqual([]);
      }
      await page.keyboard.press("Escape");
      await expect(banner(page)).toHaveCount(0);
    }
  }
  console.log(`above the graph in ${above.length} of ${models.length * 4}: ${above.join("; ")}`);
  expect(wrong).toEqual([]);
}

test("the banner covers nothing in the hardest bundled models @ci", async ({ page }) => {
  test.setTimeout(180_000);
  await look(page, HARDEST);
});

test("the banner covers nothing in any bundled model", async ({ page }) => {
  test.setTimeout(900_000);
  await look(page, ALL);
});

test("with no room over the graph, it has a row of its own above it @ci", async ({ page }) => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "banner770-")), "bistable_attractor.py");
  copyFileSync(path.resolve("../backend/demos/bistable_attractor.py"), file);
  await page.addInitScript(() => localStorage.setItem("psyneuview.components.start", "open"));
  await page.goto("/");
  await openModel(page, file);
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 1500 }).catch(() => {});
  await fitGraph(page);
  await zoomIn(page, 6);
  await page.getByPlaceholder("Search components…").fill("AfterNCalls");
  await page.getByTestId("palette-sidebar").locator('[data-testid="palette-item"][data-type="AfterNCalls"]').first().click();
  await expect(banner(page)).toBeVisible();
  await expect(banner(page)).toHaveAttribute("data-place", "above");
  expect(await under(page, "place-component-hint")).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("graph-banner-row")).toBeEmpty();
});
