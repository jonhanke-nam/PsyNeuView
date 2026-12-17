/**
 * Components: keep placing until Esc, and fewer clicks to common items (#696).
 *
 * - Picked up, a component stays picked up: each click on the graph places
 *   another, until Esc. The hint says so. The setting Place once (Settings ▸
 *   General ▸ Editing the graph ▸ After placing a component) restores one
 *   placement per pick.
 * - #706 (the owner's revision): no Common section; Recent is a setting, off
 *   by default, leading a category's strip menu when on. A first pick of
 *   TransferMechanism from the strip is 4 clicks (menu, Processing, Transfer,
 *   row); the folds are remembered, so later picks are 2.
 * - Typing in the panel or a strip menu goes to search.
 * - Place mode shows itself (the owner's design): the category's strip tile
 *   shows the picked icon with a "+∞" badge, and a click on it ends placing;
 *   a hint bar with a Done button; a ghost at the pointer that hides over an
 *   existing mechanism; a screen-reader announcement.
 * - #717: a click on the picked component again keeps it picked (it used to
 *   put it down), and the hint bar pulses "Still placing …", standing still
 *   under Reduce motion. Esc, Done and the strip tile still end placing; in
 *   Place once, the repeat click keeps the pick for its one placement.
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
/** The Recent rows in the open strip menu (#706). */
const recentRows = (page: Page) => menu(page).locator('[data-section="recent"] > [data-testid="palette-item"]');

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
  // #706: no Common section; TransferMechanism is in its fold, Processing ▸ Transfer.
  const transfer = menu(page).locator('[data-testid="palette-tree-group"][data-node-id="mechanisms.processing.transfer"]');
  if (!(await transfer.isVisible())) {
    await menu(page).locator('[data-testid="palette-tree-group"][data-node-id="mechanisms.processing"]').click();
    clicks++;
  }
  if ((await transfer.getAttribute("aria-expanded")) === "false") {
    await transfer.click();
    clicks++;
  }
  await menu(page).locator('[data-tree-group="mechanisms.processing.transfer"] > [data-testid="palette-tree-children"] > [data-type="TransferMechanism"]').click();
  await expect(menu(page)).toHaveCount(0);
  clicks++;
  return clicks;
}

test.describe("Components: keep placing until Esc (#696)", { tag: "@ci" }, () => {
  test("pick TransferMechanism, click the graph 3 times: 3 nodes; Esc ends it", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, "strip");
    const before = await nodes(page).count();
    // #706: with Common gone, a first pick opens the menu, unfolds Processing
    // and Transfer, and picks the row: 4 clicks (the folds are remembered, so
    // the next pick is 2). 1 click to place.
    expect(await pickTransferFromStrip(page)).toBe(4);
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

  test("#706: no Common section; Recent is off by default, and on it leads a category's strip menu", async ({ page }) => {
    await open(page, "strip", { psyneuview_palette_recents: JSON.stringify(["Linear", "DDM", "LCAMechanism", "KWTAMechanism"]) });
    for (const cat of ["compositions", "mechanisms", "projections", "functions", "conditions"]) {
      await page.locator(`[data-testid="palette-category"][data-category="${cat}"]`).click();
      await expect(menu(page)).toBeVisible();
      await expect(menu(page).getByText(/^Common$/i)).toHaveCount(0);
      await expect(menu(page).locator('[data-section="recent"]')).toHaveCount(0);
      await page.getByTestId("palette-flyout-close").click();
    }
    // Off, only the switch shows: Recent means and Clear are nested under it.
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-section-appearance").click();
    await expect(page.getByTestId("setting-components-show-recent")).toBeVisible();
    for (const id of ["recent-means", "recent-count", "recent-within", "recent-unit", "clear-recent"]) {
      await expect(page.getByTestId(`setting-components-${id}`), id).toHaveCount(0);
    }
    // On: this category's last 2 (Linear is a function), with a divider below.
    await page.getByTestId("setting-components-show-recent").selectOption("on");
    await expect(page.getByTestId("setting-components-recent-means")).toHaveValue("count");
    await page.getByTestId("setting-components-recent-count").selectOption("2");
    await page.keyboard.press("Escape");
    await page.locator('[data-testid="palette-category"][data-category="mechanisms"]').click();
    expect(await recentRows(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-type")))).toEqual(["DDM", "LCAMechanism"]);
    await expect(menu(page).locator('[data-section="recent"]').getByTestId("palette-recent-divider")).toBeVisible();
    // Clear empties it, and the button is then disabled.
    await page.getByTestId("palette-flyout-close").click();
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-section-appearance").click();
    await page.getByTestId("setting-components-clear-recent").click();
    await expect(page.getByTestId("setting-components-clear-recent")).toBeDisabled();
    await page.keyboard.press("Escape");
    await page.locator('[data-testid="palette-category"][data-category="mechanisms"]').click();
    await expect(menu(page).locator('[data-section="recent"]')).toHaveCount(0);
  });

  test("#706: Recent means the last N, the last k minutes or hours, or this session; only the chosen one's field shows", async ({ page }) => {
    test.setTimeout(120_000);
    // DDM 2 hours ago, LCAMechanism 10 minutes ago, both before this session.
    await page.addInitScript(() => {
      const now = Date.now();
      localStorage.setItem("psyneuview_palette_recents", JSON.stringify([
        { type: "LCAMechanism", at: now - 10 * 60_000 },
        { type: "DDM", at: now - 2 * 3_600_000 },
      ]));
    });
    await open(page, "strip", { "psyneuview.components.showRecent": "true" });
    const shownRecent = async () => {
      await page.locator('[data-testid="palette-category"][data-category="mechanisms"]').click();
      const types = await recentRows(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-type")));
      await page.getByTestId("palette-flyout-close").click();
      return types;
    };
    const means = async (mode: "count" | "time" | "session") => {
      await page.getByTestId("settings-button").click();
      await page.getByTestId("settings-section-appearance").click();
      await page.getByTestId("setting-components-recent-means").selectOption(mode);
      // Only the chosen one's own field.
      await expect(page.getByTestId("setting-components-recent-count")).toHaveCount(mode === "count" ? 1 : 0);
      await expect(page.getByTestId("setting-components-recent-within")).toHaveCount(mode === "time" ? 1 : 0);
      await expect(page.getByTestId("setting-components-recent-unit")).toHaveCount(mode === "time" ? 1 : 0);
      await expect(page.getByTestId("setting-components-clear-recent")).toBeVisible();
      await page.keyboard.press("Escape");
    };
    // The last 3 (default): both, newest first.
    expect(await shownRecent()).toEqual(["LCAMechanism", "DDM"]);
    // The last hour (default k): only LCAMechanism.
    await means("time");
    expect(await shownRecent()).toEqual(["LCAMechanism"]);
    // This session: nothing yet; then a component placed now is.
    await means("session");
    expect(await shownRecent()).toEqual([]);
    await pickTransferFromStrip(page);
    const [p] = await spots(page, 1);
    const n = await nodes(page).count();
    await page.mouse.click(p.x, p.y);
    await expect(nodes(page)).toHaveCount(n + 1, { timeout: 30_000 });
    await page.keyboard.press("Escape");
    expect(await shownRecent()).toEqual(["TransferMechanism"]);
    // Back to the last N: all three, newest first.
    await means("count");
    expect(await shownRecent()).toEqual(["TransferMechanism", "LCAMechanism", "DDM"]);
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
    await open(page, "open", { psyneuview_palette_expanded: JSON.stringify(["mechanisms", "mechanisms.processing", "mechanisms.processing.transfer"]) });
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

  test("#717: clicking the picked row again keeps it picked; 3 graph clicks then give 3 nodes; Esc ends it", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, "open", { psyneuview_palette_expanded: JSON.stringify(["mechanisms", "mechanisms.processing", "mechanisms.processing.transfer"]) });
    const row = page.getByTestId("palette-sidebar").locator('[data-testid="palette-item"][data-type="TransferMechanism"]').first();
    const before = await nodes(page).count();
    await row.click();
    await expect(row).toHaveAttribute("data-armed", "true");
    await expect(hint(page)).not.toHaveAttribute("data-still-placing", /.*/);
    // Clicked again: still picked, and the hint says so, with its pulse.
    await row.click();
    await expect(row).toHaveAttribute("data-armed", "true");
    await expect(hint(page)).toHaveAttribute("data-still-placing", "true");
    await expect(hint(page)).toContainText("Still placing TransferMechanism. Click the graph to add · Done (Esc)");
    await expect(hint(page)).toHaveClass(/pnv-place-hint-pulse/);
    expect(await hint(page).evaluate((e) => getComputedStyle(e).animationName)).toBe("pnv-place-hint-pulse");
    await expect(page.getByTestId("place-component-announce")).toHaveText("Still placing TransferMechanism. Press Escape to finish");
    // The note goes back to the usual one after a moment.
    await expect(hint(page)).not.toHaveAttribute("data-still-placing", /.*/, { timeout: 5_000 });
    await expect(hint(page)).toContainText("Placing TransferMechanism: click to add");
    for (const p of await spots(page, 3)) {
      const n = await nodes(page).count();
      await page.mouse.click(p.x, p.y);
      await expect(nodes(page)).toHaveCount(n + 1, { timeout: 30_000 });
    }
    await expect(nodes(page)).toHaveCount(before + 3);
    await expect(row).toHaveAttribute("data-armed", "true");
    // Esc still ends it.
    await page.keyboard.press("Escape");
    await expect(hint(page)).toHaveCount(0);
    await expect(row).not.toHaveAttribute("data-armed", /.*/);
  });

  test("#717: picking a different component switches; Reduce motion keeps the note but stills the pulse", async ({ page }) => {
    await open(page, "open", {
      psyneuview_palette_expanded: JSON.stringify(["mechanisms", "mechanisms.processing", "mechanisms.processing.transfer"]),
      "psyneuview.appearance.reduceMotion": "on",
    });
    const sidebar = page.getByTestId("palette-sidebar");
    const transfer = sidebar.locator('[data-testid="palette-item"][data-type="TransferMechanism"]').first();
    await transfer.click();
    await transfer.click();
    await expect(hint(page)).toHaveAttribute("data-still-placing", "true");
    expect(await hint(page).evaluate((e) => getComputedStyle(e).animationName)).toBe("none");
    // Another component, found by search: switched, and the "still" note
    // clears at once.
    await page.getByPlaceholder("Search components…").fill("LCAMechanism");
    const lca = sidebar.locator('[data-testid="palette-item"][data-type="LCAMechanism"]').first();
    await lca.click();
    await expect(lca).toHaveAttribute("data-armed", "true");
    await expect(sidebar.locator('[data-testid="palette-item"][data-armed="true"]')).toHaveCount(1);
    await expect(hint(page)).not.toHaveAttribute("data-still-placing", /.*/);
    await expect(hint(page)).toContainText("Placing LCAMechanism");
    await page.getByTestId("place-component-done").click();
    await expect(hint(page)).toHaveCount(0);
  });

  test("#717: Place once: a repeat click keeps the pick, and one placement puts it back", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, "open", {
      psyneuview_palette_expanded: JSON.stringify(["mechanisms", "mechanisms.processing", "mechanisms.processing.transfer"]),
      "psyneuview.graph.placeMode": "once",
    });
    const row = page.getByTestId("palette-sidebar").locator('[data-testid="palette-item"][data-type="TransferMechanism"]').first();
    const before = await nodes(page).count();
    await row.click();
    await row.click();
    await expect(row).toHaveAttribute("data-armed", "true");
    await expect(hint(page)).toContainText("Still placing TransferMechanism. Click the graph to add · Esc to cancel");
    const [p] = await spots(page, 1);
    await page.mouse.click(p.x, p.y);
    await expect(nodes(page)).toHaveCount(before + 1, { timeout: 30_000 });
    await expect(hint(page)).toHaveCount(0);
    await expect(row).not.toHaveAttribute("data-armed", /.*/);
  });
});
