/**
 * Settings ▸ Appearance hides scheduling-condition arrows (#53).
 *
 * PsyNeuLink's show_graph() doesn't draw graph-structure conditions, so the
 * canvas hides their dashed arrows to match it. Hidden by default since #123
 * (the clean look); hidden, the legend's rows that explain them go too (the
 * Legend itself is always there since #609, for the colours and marks). Showing
 * them in Settings holds for the next model opened, over the default.
 */
import { mutatingTest as test, expect } from "./test-base";
import { copyFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

type Page = import("@playwright/test").Page;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.resolve(__dirname, "fixtures", "gsc_afternodes.py");

function scratchModel(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "arrows53-"));
  const file = path.join(dir, "gsc_afternodes.py");
  copyFileSync(FIXTURE, file);
  return file;
}

async function openModel(page: Page, model: string) {
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await prompt.press("Enter");
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
  await expect(page.locator('.react-flow__node[data-id="TARGET"]')).toBeVisible({ timeout: 60_000 });
}

test("scheduling arrows are hidden by default and can be shown (#53, #123)", { tag: "@ci" }, async ({ page }) => {
  const arrows = page.locator(".react-flow__edge-gscEdge");
  await page.goto("/");
  await openModel(page, scratchModel());
  // Hidden by default (#123): the projections draw, the arrows and their
  // legend rows don't.
  await expect(page.locator(".react-flow__edge").first()).toBeVisible({ timeout: 30_000 });
  await expect(arrows).toHaveCount(0);
  await page.getByTestId("gsc-legend-show").click();
  await expect(page.getByTestId("legend-marks")).toBeVisible();
  await expect(page.getByTestId("legend-conditions")).toHaveCount(0);

  await page.getByTestId("settings-button").click();
  await page.getByTestId("settings-section-appearance").click();
  await expect(page.getByTestId("setting-graph-scheduling-arrows")).toHaveValue("hidden");
  await page.getByTestId("setting-graph-scheduling-arrows").selectOption("shown");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-panel")).toBeHidden();

  // Drawn at once, with the legend rows that explain them.
  await expect(arrows).toHaveCount(3, { timeout: 30_000 });
  await expect(page.getByTestId("legend-conditions")).toBeVisible();

  // And the choice wins over the default for the next model opened.
  await page.reload();
  await openModel(page, scratchModel());
  await expect(arrows).toHaveCount(3, { timeout: 30_000 });
});
