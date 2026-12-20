/**
 * The screenshot sheet for #913 (decision B): every bundled reference model
 * in the new Automatic (Standard, PsyNeuView's rows) beside show_graph's
 * arrangement, which Automatic meant before. Not a check: pictures, attached
 * to the run's report, for the owner to look over before the default
 * changes. `@release`, so it runs with the all-reference-models check
 * (`gh workflow run e2e.yml --ref <branch> -f mode=release`); the attachments
 * are in the merged report (playwright-results-<run>).
 *
 * Not in CI: slow (every reference model, twice) and pictures only; release mode runs it.
 *
 * Each model is opened from a copy with no layout of its own, so Automatic
 * applies, with the settings a new user has (spacing, inputs on the bottom).
 */
import { readOnlyTest as test, expect, closePalette, pickLayoutStyle } from "./test-base";
import type { Page } from "@playwright/test";
import { copyFileSync, mkdtempSync, readdirSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REFERENCE = path.resolve(__dirname, "..", "..", "backend", "reference_models");
const MODELS = readdirSync(REFERENCE)
  .filter((f) => f.endsWith(".py"))
  .map((f) => f.slice(0, -3))
  .sort();

/** The model alone, in a folder of its own: no layout beside it. */
function bareCopy(name: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), "automatic-sheet-"));
  copyFileSync(path.join(REFERENCE, `${name}.py`), path.join(dir, `${name}.py`));
  return path.join(dir, `${name}.py`);
}

async function settle(page: Page) {
  await page.waitForTimeout(2500);
}

async function shoot(page: Page, name: string) {
  const body = await page.getByTestId("graph-canvas").screenshot();
  await test.info().attach(name, { body, contentType: "image/png" });
}

for (const [i, model] of MODELS.entries()) {
  test(`${String(i + 1).padStart(2, "0")} ${model}: Standard beside show_graph's arrangement (#913)`, { tag: "@release" }, async ({ page }) => {
    test.setTimeout(240_000);
    await page.addInitScript(() => {
      // A new user's settings, not the suite's.
      localStorage.setItem("psyneuview.graph.layoutDefault", "layered");
      localStorage.setItem("psyneuview.graph.layoutSpacing", "default");
      localStorage.setItem("psyneuview.graph.ioRows", "layouts");
    });
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto("/");
    await closePalette(page);
    await page.getByTestId("open-menu").click();
    await page.getByTestId("open-menu-open-from-path").click();
    const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
    await prompt.fill(bareCopy(model));
    await prompt.press("Enter");
    await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
    await expect(page.getByTestId("graph-canvas").locator(".react-flow__node").first()).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-mode", "auto");
    await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-style", "layered");
    await settle(page);
    await shoot(page, `${model} - new Automatic (Standard)`);

    await pickLayoutStyle(page, "showgraph");
    await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-style", "showgraph");
    await expect(page.locator(".react-flow__edge path.pnv-edge-showgraph").first()).toBeAttached({ timeout: 60_000 }).catch(() => {});
    await settle(page);
    await shoot(page, `${model} - today's Automatic (show_graph's arrangement)`);
  });
}
