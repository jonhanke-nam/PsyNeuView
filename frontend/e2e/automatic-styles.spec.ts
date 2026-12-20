/**
 * Your own automatic styles (#914): made from Automatic ▾, yours in every
 * model, and with "Save with this model" kept beside the model so someone
 * opening it without the style sees the same arrangement.
 */
import { mutatingTest as test, expect, closePalette } from "./test-base";
import type { Page } from "@playwright/test";
import { copyFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEMO = path.resolve(__dirname, "../../backend/demos/feedforward_network.py");

async function openPath(page: Page, file: string) {
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
}

test("a style of your own, saved with the model, arranges it for someone without it (#914)", { tag: "@ci" }, async ({ page }) => {
  const dir = mkdtempSync(path.join(tmpdir(), "own-style-"));
  const file = path.join(dir, "feedforward_network.py");
  copyFileSync(DEMO, file);
  await page.goto("/");
  await closePalette(page);
  await openPath(page, file);
  await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-mode", "auto");

  await page.getByTestId("layout-automatic-menu-button").click();
  await expect(page.getByTestId("layout-style-edit")).toBeDisabled();
  await page.getByTestId("layout-style-new").click();
  const dialog = page.getByTestId("automatic-style-dialog");
  await expect(dialog).toBeVisible();
  // Every value starts at Standard's.
  await expect(page.getByTestId("automatic-style-based-on")).toHaveValue("layered");
  await expect(page.getByTestId("automatic-style-row-gap")).toHaveValue("120");
  await page.getByTestId("automatic-style-name").fill("Wide rows");
  await page.getByTestId("automatic-style-row-gap").fill("260");
  await page.getByTestId("automatic-style-with-model").check();
  await page.getByTestId("automatic-style-save").click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId("layout-switch-automatic")).toHaveText("Automatic: Wide rows");

  // Someone without the style: nothing remembered in this browser, the model opened again.
  await page.evaluate(() => {
    localStorage.removeItem("psyneuview.graph.userLayoutStyles");
    localStorage.removeItem("psyneuview.graph.layoutStyleByModel");
  });
  await page.reload();
  await closePalette(page);
  await openPath(page, file);
  await expect(page.getByTestId("layout-switch-automatic")).toHaveText("Automatic: Wide rows", { timeout: 30_000 });
  await page.getByTestId("layout-automatic-menu-button").click();
  await expect(page.getByTestId("layout-automatic-menu")).toContainText("(saved with this model)");
});
