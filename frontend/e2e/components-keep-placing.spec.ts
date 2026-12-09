/**
 * Components: keep placing until Esc, and fewer clicks to common items (#696).
 *
 * - Picked up, a component stays picked up: each click on the graph places
 *   another, until Esc. The hint says so. The setting Place once (Settings ▸
 *   General ▸ Editing the graph ▸ After placing a component) restores one
 *   placement per pick.
 * - Each category's strip menu starts with its common components (plus Recent
 *   and Favorites), so they are one click from the strip: opening the strip
 *   menu to placing a TransferMechanism is 2 clicks plus the click on the
 *   graph (it was 4 plus that click before #695 and #696).
 * - Typing in the panel or a strip menu goes to search.
 * - Place mode shows itself (the owner's design): the category's strip tile
 *   shows the picked icon with a "+∞" badge, and a click on it ends placing;
 *   a hint bar with a Done button; a ghost at the pointer that hides over an
 *   existing mechanism; a screen-reader announcement.
 */
import { readOnlyTest as test, expect } from "./test-base";
import { readFileSync, writeFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fixturePath } from "./fixtures";

type Page = import("@playwright/test").Page;

async function open(page: Page, start: "strip" | "open", extra: Record<string, string> = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(({ start, extra }) => {
    localStorage.setItem("psyneuview.components.start", start);
    for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
  }, { start, extra });
  const dir = mkdtempSync(path.join(tmpdir(), "keep-placing-"));
  const file = path.join(dir, "two_mech_projection.py");
  writeFileSync(file, readFileSync(fixturePath("two_mech_projection"), "utf8"));
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await prompt.press("Enter");
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("palette-sidebar")).toBeVisible();
}

const nodes = (page: Page) => page.locator(".react-flow__node-mechanismNode");
const menu = (page: Page) => page.getByTestId("palette-compact-flyout");
const hint = (page: Page) => page.getByTestId("place-component-hint");
/** The rows under a section heading in the open strip menu. */
const sectionRows = (page: Page, heading: string) =>
  menu(page).getByTestId("palette-section").filter({
    has: page.locator(':scope > [data-testid="palette-section-heading"]', { hasText: new RegExp(`^${heading}$`) }),
  }).locator(':scope > [data-testid="palette-item"]');

/** Empty spots down the left of the graph, clear of the model's two nodes. */
async function spots(page: Page, n: number) {
  const pane = (await page.locator(".react-flow__pane").boundingBox())!;
  return Array.from({ length: n }, (_, i) => ({ x: pane.x + 110, y: pane.y + 120 + i * 170 }));
}

/** Clicks from the strip to TransferMechanism picked up: the category, then the row. */
async function pickTransferFromStrip(page: Page): Promise<number> {
  let clicks = 0;
  await page.locator('[data-testid="palette-category"][data-category="mechanisms"]').click();
  clicks++;
  await sectionRows(page, "Common").and(page.locator('[data-type="TransferMechanism"]')).click();
  await expect(menu(page)).toHaveCount(0);
  clicks++;
  return clicks;
}

test.describe("Components: keep placing until Esc (#696)", { tag: "@ci" }, () => {
  test("pick TransferMechanism, click the graph 3 times: 3 nodes; Esc ends it", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, "strip");
    const before = await nodes(page).count();
    // Opening the strip menu to placing it: 2 clicks to pick it up, 1 to place.
    expect(await pickTransferFromStrip(page)).toBe(2);
    await expect(hint(page)).toContainText("Placing TransferMechanism: click to add · keep clicking for more · Done (Esc)");
    await expect(page.getByTestId("place-component-announce")).toHaveText("Placing TransferMechanism. Press Escape to finish");
    for (const p of await spots(page, 3)) {
      const n = await nodes(page).count();
      await page.mouse.click(p.x, p.y);
      await expect(nodes(page)).toHaveCount(n + 1, { timeout: 30_000 });
      // Still picked up.
      await expect(hint(page)).toBeVisible();
    }
    await expect(nodes(page)).toHaveCount(before + 3);
    await page.keyboard.press("Escape");
    await expect(hint(page)).toHaveCount(0);
    // A click now places nothing.
    const [extra] = await spots(page, 1);
    await page.mouse.click(extra.x + 600, extra.y);
    await page.waitForTimeout(800);
    await expect(nodes(page)).toHaveCount(before + 3);
  });

  test("Place once: one placement per pick", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, "strip", { "psyneuview.graph.placeMode": "once" });
    const before = await nodes(page).count();
    await pickTransferFromStrip(page);
    await expect(hint(page)).toContainText("should go");
    const [p] = await spots(page, 1);
    await page.mouse.click(p.x, p.y);
    await expect(nodes(page)).toHaveCount(before + 1, { timeout: 30_000 });
    await expect(hint(page)).toHaveCount(0);
  });

  test("the setting is in Settings ▸ General ▸ Editing the graph, Keep placing by default", async ({ page }) => {
    await open(page, "strip");
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-section-general").click();
    const select = page.getByTestId("setting-place-mode");
    await expect(select).toHaveValue("keep");
    await expect(select.locator("option")).toHaveText(["Keep placing until Esc (default)", "Place once"]);
    await select.selectOption("once");
    expect(await page.evaluate(() => localStorage.getItem("psyneuview.graph.placeMode"))).toBe("once");
  });

  test("common items are one click from each category's strip menu", async ({ page }) => {
    await open(page, "strip");
    const want: Record<string, string[]> = {
      mechanisms: ["TransferMechanism", "ProcessingMechanism", "DDM"],
      projections: ["MappingProjection"],
      compositions: ["Composition", "AutodiffComposition"],
      functions: ["Linear", "Logistic"],
    };
    for (const [cat, types] of Object.entries(want)) {
      await page.locator(`[data-testid="palette-category"][data-category="${cat}"]`).click();
      await expect(menu(page)).toBeVisible();
      // At the top of the menu.
      await expect(menu(page).getByTestId("palette-section-heading").first()).toHaveText("Common");
      expect(await sectionRows(page, "Common").evaluateAll((els) => els.map((e) => e.getAttribute("data-type"))), cat).toEqual(types);
      await page.getByTestId("palette-flyout-close").click();
    }
  });

  test("Recent leads a category's strip menu once something was placed", async ({ page }) => {
    await open(page, "strip", { psyneuview_palette_recents: JSON.stringify(["Linear", "DDM"]) });
    await page.locator('[data-testid="palette-category"][data-category="mechanisms"]').click();
    // This category's recent ones only (Linear is a function).
    await expect(menu(page).getByTestId("palette-section-heading").first()).toHaveText("Recent");
    expect(await sectionRows(page, "Recent").evaluateAll((els) => els.map((e) => e.getAttribute("data-type")))).toEqual(["DDM"]);
  });

  test("typing goes to search, in a strip menu and in the open panel", async ({ page }) => {
    await open(page, "strip");
    await page.locator('[data-testid="palette-category"][data-category="mechanisms"]').click();
    await page.keyboard.type("lca");
    await expect(menu(page).getByTestId("palette-flyout-search")).toHaveValue("lca");
    await expect(menu(page).getByTestId("palette-flyout-results").locator('[data-type="LCAMechanism"]')).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu(page)).toHaveCount(0);

    await page.getByTestId("palette-strip-expand").click();
    const sidebar = page.getByTestId("palette-sidebar");
    await sidebar.getByRole("button", { name: /^Mechanisms$/i }).first().focus();
    await page.keyboard.type("ddm");
    await expect(page.getByPlaceholder("Search components…")).toHaveValue("ddm");
    await expect(page.getByPlaceholder("Search components…")).toBeFocused();
  });

  test("the strip tile shows the picked icon and +∞; Done ends placing; clicking the tile ends it too", async ({ page }) => {
    await open(page, "strip");
    const tile = page.locator('[data-testid="palette-category"][data-category="mechanisms"]');
    await expect(tile.getByTestId("palette-category-badge")).toHaveCount(0);
    await pickTransferFromStrip(page);
    await expect(tile).toHaveAttribute("data-picked", "TransferMechanism");
    await expect(tile).toHaveAttribute("data-active", "true");
    await expect(tile.getByTestId("palette-category-badge")).toHaveText("+∞");
    // The picked component's own icon, not the category's.
    const picked = await tile.locator("svg, img").first().evaluate((e) => e.outerHTML);
    // Done ends it, and everything clears at once.
    await page.getByTestId("place-component-done").click();
    await expect(hint(page)).toHaveCount(0);
    await expect(tile).not.toHaveAttribute("data-picked", /.*/);
    await expect(tile.getByTestId("palette-category-badge")).toHaveCount(0);
    expect(await tile.locator("svg, img").first().evaluate((e) => e.outerHTML)).not.toBe(picked);
    await expect(page.getByTestId("place-ghost")).toHaveCount(0);
    // Picked again, a click on the tile ends it.
    await pickTransferFromStrip(page);
    await expect(tile).toHaveAttribute("data-picked", "TransferMechanism");
    await tile.click();
    await expect(hint(page)).toHaveCount(0);
    await expect(menu(page)).toHaveCount(0);
  });

  test("Place once: the badge is a plain +", async ({ page }) => {
    await open(page, "strip", { "psyneuview.graph.placeMode": "once" });
    await pickTransferFromStrip(page);
    const tile = page.locator('[data-testid="palette-category"][data-category="mechanisms"]');
    await expect(tile.getByTestId("palette-category-badge")).toHaveText("+");
    await expect(page.getByTestId("place-component-done")).toHaveCount(0);
  });

  test("the ghost follows the pointer and hides over an existing node, where a click selects", async ({ page }) => {
    await open(page, "strip");
    const before = await nodes(page).count();
    await pickTransferFromStrip(page);
    const ghost = page.getByTestId("place-ghost");
    const [p] = await spots(page, 1);
    await page.mouse.move(p.x, p.y);
    await expect(ghost).toBeVisible();
    await expect(ghost).toHaveText("TransferMechanism");
    const g = (await ghost.boundingBox())!;
    expect(Math.abs(g.x + g.width / 2 - p.x)).toBeLessThan(3);
    expect(Math.abs(g.y + g.height / 2 - p.y)).toBeLessThan(3);
    // Over a mechanism: hidden, the plain pointer, and a click selects it.
    const target = nodes(page).first();
    const b = (await target.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await expect(ghost).toBeHidden();
    await expect(ghost).toHaveAttribute("data-hidden", "node");
    expect(await target.evaluate((e) => getComputedStyle(e).cursor)).toBe("default");
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await expect(target).toHaveClass(/selected/);
    await page.waitForTimeout(800);
    await expect(nodes(page)).toHaveCount(before);
    // Still placing.
    await expect(hint(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(ghost).toHaveCount(0);
  });

  test("the picked row in the open panel stays highlighted while placing", async ({ page }) => {
    await open(page, "open", { psyneuview_palette_expanded: JSON.stringify(["mechanisms"]) });
    const row = page.getByTestId("palette-sidebar").locator('[data-testid="palette-item"][data-type="TransferMechanism"]').first();
    await row.click();
    await expect(row).toHaveAttribute("data-armed", "true");
    const [p] = await spots(page, 1);
    const n = await nodes(page).count();
    await page.mouse.click(p.x, p.y);
    await expect(nodes(page)).toHaveCount(n + 1, { timeout: 30_000 });
    await expect(row).toHaveAttribute("data-armed", "true");
    await page.keyboard.press("Escape");
    await expect(row).not.toHaveAttribute("data-armed", /.*/);
  });
});
