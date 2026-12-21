import { readOnlyTest as test, expect } from "./test-base";
import type { Page } from "@playwright/test";
import path from "path";
import { fileURLToPath } from "url";

/**
 * #24, #913: on a first run, models with no layout of their own open in
 * show_graph's arrangement, and Settings ▸ Appearance says that is the
 * default (for rc5 it stays the default, until the Standard layout review).
 * Standard is listed beside it. (The shared test setup stores a default for
 * the rest of the suite, so this spec clears it, as a new user's browser
 * would have none.) A default of show_graph's arrangement stays as it is,
 * with no notice.
 */
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEMO = path.resolve(__dirname, "../../backend/demos/feedforward_network.py");

async function openDemo(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("app-toolbar")).toBeVisible({ timeout: 30000 });
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(DEMO);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60000 });
}

test("a first run opens models in show_graph's arrangement, the default in Settings, with Standard listed @ci", async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem("psyneuview.graph.layoutDefault"));
  const asked: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/model/show-graph") && (r.postData() || "").includes('"format":"dot"')) asked.push(r.url());
  });
  await openDemo(page);

  // The default, so the button says just "Automatic"; show_graph was asked for its arrangement.
  await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-style", "showgraph");
  await expect(page.getByTestId("layout-switch-automatic")).toHaveText("Automatic");
  await expect.poll(() => asked.length, { timeout: 30000 }).toBeGreaterThan(0);
  // …and its edges follow show_graph's own courses (#23). Attached, not
  // visible: a straight up-and-down line has an empty box (#694).
  await expect(page.locator(".react-flow__edge path.pnv-edge-showgraph").first()).toBeAttached({ timeout: 30000 });

  // Standard is in Automatic ▾ for everyone.
  await page.getByTestId("layout-automatic-menu-button").click();
  await expect(page.getByTestId("layout-style-option-layered")).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByTestId("settings-button").click();
  await expect(page.getByTestId("settings-panel")).toBeVisible();
  await page.getByTestId("settings-section-appearance").click();
  const setting = page.getByTestId("setting-graph-layout-default");
  await expect(setting).toHaveValue("showgraph");
  await expect(setting.locator('option[value="showgraph"]')).toHaveText("show_graph (default)");
  await expect(setting.locator('option[value="layered"]')).toHaveText("Standard");
});

test("a default of show_graph's arrangement stays, with no notice (#913, rc5) @ci", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("psyneuview.graph.layoutDefault", "showgraph");
    localStorage.removeItem("psyneuview.graph.standardMigrated");
    localStorage.removeItem("psyneuview.graph.standardNotice");
  });
  await openDemo(page);
  await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-style", "showgraph");
  await page.waitForTimeout(1000);
  await expect(page.getByText(/Automatic layouts now use Standard/)).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("psyneuview.graph.layoutDefault"))).toBe("showgraph");
});
