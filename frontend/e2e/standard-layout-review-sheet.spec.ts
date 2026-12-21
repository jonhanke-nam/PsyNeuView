/**
 * The three-column sheet for the Standard layout review (#950): every bundled
 * reference model as people see it today (its shipped Library layout), in
 * Standard, and in show_graph's arrangement. Pictures and geometry only, not a
 * check: each picture is attached with the canvas's nodes and lines as drawn
 * (readGeometry, in flow units) and the nothing-hidden score of them, so the
 * review can measure crossings, line length, bends and loop sides offline.
 *
 * Not in CI: slow (every reference model, three times) and pictures only; release mode runs it
 * (`gh workflow run e2e.yml --ref <branch> -f mode=release`); the attachments
 * are in the merged report (playwright-results-<run>).
 *
 * Library: the model opened with its shipped files beside it. Standard and
 * show_graph: a copy with no layout of its own, with a new user's settings.
 */
import { readOnlyTest as test, expect, closePalette, pickLayoutStyle } from "./test-base";
import type { Page } from "@playwright/test";
import { copyFileSync, mkdtempSync, readdirSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";
import { scoreGeometry } from "../src/utils/nothingHidden";
import { readGeometry } from "./nothingHiddenRead";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REFERENCE = path.resolve(__dirname, "..", "..", "backend", "reference_models");
const MODELS = readdirSync(REFERENCE)
  .filter((f) => f.endsWith(".py"))
  .map((f) => f.slice(0, -3))
  .sort();

/** The model with its shipped files (its Library layout) beside it. */
function fullCopy(name: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), "std-review-lib-"));
  for (const f of readdirSync(REFERENCE)) {
    if (f === `${name}.py` || f.startsWith(`${name}.`)) copyFileSync(path.join(REFERENCE, f), path.join(dir, f));
  }
  return path.join(dir, `${name}.py`);
}

/** The model alone: no layout beside it. */
function bareCopy(name: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), "std-review-bare-"));
  copyFileSync(path.join(REFERENCE, `${name}.py`), path.join(dir, `${name}.py`));
  return path.join(dir, `${name}.py`);
}

async function open(page: Page, file: string) {
  // A fresh page for each model, so one model's state never carries into the next.
  await page.goto("/");
  await closePalette(page);
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await prompt.press("Enter");
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
  await expect(page.getByTestId("graph-canvas").locator(".react-flow__node").first()).toBeVisible({ timeout: 90_000 });
}

async function capture(page: Page, model: string, column: string) {
  await page.waitForTimeout(3000);
  const sw = page.getByTestId("layout-switch");
  const state = { mode: await sw.getAttribute("data-mode"), style: await sw.getAttribute("data-style") };
  const body = await page.getByTestId("graph-canvas").screenshot();
  await test.info().attach(`${model} - ${column}.png`, { body, contentType: "image/png" });
  const geo = await readGeometry(page);
  const score = scoreGeometry(geo);
  await test.info().attach(`${model} - ${column}.json`, {
    body: JSON.stringify({ model, column, state, score, geometry: geo }),
    contentType: "application/json",
  });
}

for (const [i, model] of MODELS.entries()) {
  test(`${String(i + 1).padStart(2, "0")} ${model}: Library layout, Standard and show_graph's arrangement (#950)`, { tag: "@release" }, async ({ page }) => {
    test.setTimeout(300_000);
    await page.addInitScript(() => {
      localStorage.setItem("psyneuview.graph.layoutDefault", "layered");
      localStorage.setItem("psyneuview.graph.layoutSpacing", "default");
      localStorage.setItem("psyneuview.graph.ioRows", "layouts");
    });
    await page.setViewportSize({ width: 1600, height: 1000 });

    await open(page, fullCopy(model));
    await capture(page, model, "1 Library layout");

    await open(page, bareCopy(model));
    await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-mode", "auto");
    await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-style", "layered");
    await capture(page, model, "2 Standard");

    await pickLayoutStyle(page, "showgraph");
    await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-style", "showgraph");
    await expect(page.locator(".react-flow__edge path.pnv-edge-showgraph").first()).toBeAttached({ timeout: 60_000 }).catch(() => {});
    await capture(page, model, "3 show_graph");
  });
}
