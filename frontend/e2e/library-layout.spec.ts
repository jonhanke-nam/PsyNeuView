/**
 * #913 (decision B): show_graph's arrangement is a saved layout, and a model
 * PsyNeuView ships a layout for opens on its "Library layout".
 *
 *  - Custom ▾ ▸ New custom layout from show_graph… keeps show_graph's
 *    arrangement as a custom layout, named "show_graph" to start with.
 *  - A Reference Model's first layout is called "Library layout", and
 *    Custom ▾ ▸ Save as this model's Library layout… is there only in
 *    Developer mode (its writing the shipped file is tested in
 *    backend/tests/test_library_layout.py).
 */
import { mutatingTest as test, expect, closePalette } from "./test-base";
import type { Page } from "@playwright/test";
import { copyFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HORSE_RACE = path.resolve(__dirname, "..", "..", "backend", "reference_models", "Cohen_Huston1994_horse_race.py");

async function openPath(page: Page, file: string) {
  await page.goto("/");
  await closePalette(page);
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await prompt.press("Enter");
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 3000 }).catch(() => {});
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 90_000 });
}

async function customMenu(page: Page) {
  const button = page.getByTestId("layout-custom-menu-button");
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
  await expect(page.getByTestId("layout-custom-menu")).toBeVisible();
}

test.describe("show_graph's arrangement and Library layouts (#913)", { tag: "@ci" }, () => {
  test("New custom layout from show_graph keeps show_graph's arrangement as a custom layout", async ({ page }) => {
    const dir = mkdtempSync(path.join(tmpdir(), "from-show-graph-"));
    const file = path.join(dir, "horse_race.py");
    copyFileSync(HORSE_RACE, file);
    await openPath(page, file);
    await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-mode", "auto");

    await customMenu(page);
    await page.getByTestId("custom-layout-from-show-graph").click();
    const dialog = page.getByTestId("custom-layout-name-dialog");
    await expect(dialog).toContainText("New custom layout from show_graph");
    await expect(page.getByTestId("custom-layout-name-input")).toHaveValue("show_graph");
    await page.getByTestId("custom-layout-name-ok").click();
    await expect(dialog).toHaveCount(0, { timeout: 60_000 });

    // Shown at once, in Custom, under its name.
    await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-mode", "custom");
    await expect(page.getByTestId("layout-switch-custom")).toHaveText("Custom: show_graph");
    // Automatic is still Standard.
    await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-style", "layered");
  });

  test("a Reference Model opens on its Library layout; saving one is a Developer mode action", async ({ page }) => {
    test.setTimeout(240_000);
    const refs = (await (await page.request.get("/api/reference-models")).json()).models as { name: string; title: string }[];
    const ref = refs.find((r) => r.name === "Cohen_Huston1994_horse_race")!;
    await page.goto("/");
    await closePalette(page);
    await page.getByTestId("open-menu").click();
    if (!(await page.getByTestId("file-menu-open-list").isVisible())) await page.getByTestId("file-menu-open").click();
    await page.getByTestId("open-menu-list").locator(`[data-catalog-label="${ref.title}"]`).click();
    await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-mode", "custom");

    // Outside Developer mode the save isn't offered; the first layout is the
    // Library layout, which a new layout never renames (#991).
    await customMenu(page);
    await expect(page.getByTestId("layout-save-library-layout")).toHaveCount(0);
    await expect(page.getByTestId("custom-layout-option-library")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("custom-layout-new").click();
    await expect(page.getByTestId("custom-layout-name-dialog")).toBeVisible();
    await expect(page.getByTestId("custom-layout-first-name-input")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("custom-layout-name-dialog")).toHaveCount(0);

    // In Developer mode it is, naming the shipped file (a checkout here, so it can be used).
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-section-developer").click();
    await page.getByTestId("setting-developer-mode").check();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-panel")).toHaveCount(0);
    await customMenu(page);
    const save = page.getByTestId("layout-save-library-layout");
    await expect(save).toBeVisible();
    await expect(save).toBeEnabled();
    await expect(save).toHaveAttribute("data-tip", /^Developer: .*backend\/reference_models\/Cohen_Huston1994_horse_race\.pnlview\.json/);
  });
});
