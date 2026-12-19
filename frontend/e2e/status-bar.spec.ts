/**
 * The status bar under the toolbar (#605).
 *
 * One line of one height, with or without a warning (B14); the warning
 * count reads "⚠ 1" by default; unfolding keeps keyboard focus on the toggle
 * (B3); and a model that doesn't build, even with a SyntaxError, says
 * "Didn't build" and keeps the bar and its file watcher (B8, B13).
 *
 * Screenshots land in `$SHOTS_DIR` when it is set.
 */
import { readOnlyTest as test, expect } from "./test-base";
import type { Page } from "@playwright/test";
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fixturePath } from "./fixtures";

const BASE = readFileSync(fixturePath("two_mech_projection"), "utf8");

/** A copy of the fixture in a folder of its own, optionally changed. */
function scratch(name: string, source: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), "status-bar-605-"));
  const file = path.join(dir, name);
  writeFileSync(file, source);
  return file;
}

async function shot(page: Page, name: string) {
  const dir = process.env.SHOTS_DIR;
  if (dir) await page.screenshot({ path: path.join(dir, `605-${name}.png`) });
}

async function open(page: Page, file: string) {
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await prompt.press("Enter");
  await page
    .getByRole("button", { name: /^Skip$/ })
    .click({ timeout: 5000 })
    .catch(() => {});
}

const barHeight = async (page: Page) => (await page.getByTestId("model-status-bar").boundingBox())!.height;

test.describe("the status bar (#605)", { tag: "@ci" }, () => {
  test("is one height with and without a warning, which reads ⚠ 1", async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1440, height: 900 });

    await open(page, scratch("two_mech_projection.py", BASE));
    await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("diagnostics-warning-count")).toHaveCount(0);
    await expect(page.getByTestId("status-bar-name")).toHaveText("two_mech_projection");
    await expect(page.getByTestId("diagnostics-toggle")).toContainText("2 mechanisms · 1 projection");
    const clean = await barHeight(page);
    await shot(page, "1-clean");

    // Written for a much older PsyNeuLink: one warning, from loading it (#879).
    const old = BASE.replace("# Format Version: 1.0", "# Format Version: 1.0\n# PsyNeuLink: 0.1.0");
    await open(page, scratch("two_mech_projection.py", old));
    await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
    const badge = page.getByTestId("diagnostics-warning-count");
    await expect(badge).toHaveText("⚠ 1");
    await expect(badge).toHaveAttribute("aria-label", "1 warning");
    await expect(badge).toHaveAttribute("data-tip", "1 warning: click to see it");
    expect(await barHeight(page)).toBe(clean);
    await shot(page, "2-warning");

    // Unfolding keeps focus on the toggle and keeps the bar's height.
    const toggle = page.getByTestId("diagnostics-toggle");
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(toggle).toBeFocused();
    await expect(page.getByTestId("diagnostics-warning")).toHaveCount(1);
    await expect(page.getByTestId("diagnostics-footer")).toContainText(/PsyNeuLink \d/);
    expect(await barHeight(page)).toBe(clean);
    await shot(page, "3-unfolded");
    await page.keyboard.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toBeFocused();
  });

  test("a SyntaxError says Didn't build and keeps the bar and its watcher", async ({ page }) => {
    test.setTimeout(120_000);
    const broken = scratch("broken_model.py", `${BASE}\nthis is not python (\n`);
    await open(page, broken);
    const bar = page.getByTestId("model-status-bar");
    await expect(bar).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("diagnostics-build-failed")).toHaveText("Didn’t build");
    await expect(page.getByTestId("status-bar-name")).toHaveText("broken_model.py");
    await expect(bar.getByTestId("sync-indicator")).toHaveAttribute("data-sync-kind", "watching", { timeout: 30_000 });
    await expect(bar.getByTestId("sync-indicator")).toHaveText("Watching broken_model.py");
    await shot(page, "4-didnt-build");
  });
});
