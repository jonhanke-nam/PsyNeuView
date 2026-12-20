import { readOnlyTest as test, expect } from "./test-base";
import type { Page } from "@playwright/test";
import path from "path";
import { fileURLToPath } from "url";

/**
 * #913 (decision B): on a first run, models with no layout of their own open
 * in Standard, PsyNeuView's own arrangement in rows, and Settings ▸ Appearance
 * says that is the default; show_graph isn't asked for an arrangement. (The
 * shared test setup stores a default for the rest of the suite, so this spec
 * clears it, as a new user's browser would have none.)
 *
 * Someone whose default was show_graph's arrangement before is moved to
 * Standard once, and told so once.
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

test("a first run opens models in Standard, the default in Settings (#913) @ci", async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem("psyneuview.graph.layoutDefault"));
  const asked: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/model/show-graph") && (r.postData() || "").includes('"format":"dot"')) asked.push(r.url());
  });
  await openDemo(page);

  // Standard is the default, so the button says just "Automatic".
  await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-style", "layered");
  await expect(page.getByTestId("layout-switch-automatic")).toHaveText("Automatic");
  await expect(page.locator(".react-flow__edge path.pnv-edge-showgraph")).toHaveCount(0);
  expect(asked).toEqual([]);

  await page.getByTestId("settings-button").click();
  await expect(page.getByTestId("settings-panel")).toBeVisible();
  await page.getByTestId("settings-section-appearance").click();
  const setting = page.getByTestId("setting-graph-layout-default");
  await expect(setting).toHaveValue("layered");
  await expect(setting.locator('option[value="layered"]')).toHaveText("Standard (default)");
});

test("a default of show_graph's arrangement moves to Standard once, and says so once (#913) @ci", async ({ page }) => {
  // An existing user from before #913: show_graph's arrangement as the default, not yet moved.
  await page.addInitScript(() => {
    if (sessionStorage.getItem("pnv-913-seeded")) return;
    sessionStorage.setItem("pnv-913-seeded", "1");
    localStorage.setItem("psyneuview.graph.layoutDefault", "showgraph");
    localStorage.removeItem("psyneuview.graph.standardMigrated");
    localStorage.removeItem("psyneuview.graph.standardNotice");
  });
  await openDemo(page);
  await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-style", "layered");
  await expect(page.getByText(/Automatic layouts now use Standard/)).toBeVisible({ timeout: 10000 });
  expect(await page.evaluate(() => localStorage.getItem("psyneuview.graph.layoutDefault"))).toBe("layered");

  // Once: not again on the next start.
  await page.reload();
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(DEMO);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60000 });
  await page.waitForTimeout(1000);
  await expect(page.getByText(/Automatic layouts now use Standard/)).toHaveCount(0);
});
