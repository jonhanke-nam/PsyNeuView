/**
 * The Components panel opens however it was left, and Reset panel layout
 * (#582, the owner's follow-up to #553).
 *
 * Open or folded, the panel opens next time as it was left, like the code
 * editor and the bottom panel. Settings ▸ Appearance ▸ Components panel ▸
 * "How the panel starts" only decides how it starts on a new install, or
 * after Reset panel layout. That reset (Layout ▸ Reset panel layout, or the
 * button in Settings ▸ Appearance ▸ Panels: one action) puts every panel back
 * as on a new install, says so in a notice, and the notice's Undo puts the
 * layout back.
 *
 * A fresh profile, not the shared harness: the harness seeds the code editor,
 * the bottom panel and the word list whenever they are unset, which is
 * exactly what a reset leaves them.
 */
import { test, expect, type Page } from "@playwright/test";
import { EVERYTHING, GRAPH_ONLY, expectPanels } from "./panels";

const ORIENTATION_OFFER_KEY = "psyneuview.orientation.offer";
const START_KEY = "psyneuview.components.start";
const OUTER_SIZES_KEY = "psyneuview_layout_outer_sizes";
const DOCK_KEY = "psyneuview.layout.bottomDock";

test.beforeEach(async ({ page }) => {
  // A first run offers the orientation; this is about the panels.
  await page.addInitScript((key) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, "never");
  }, ORIENTATION_OFFER_KEY);
});

async function openApp(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("app-toolbar")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("graph-canvas")).toBeVisible();
}

async function reload(page: Page) {
  await page.reload();
  await expect(page.getByTestId("graph-canvas")).toBeVisible({ timeout: 30_000 });
}

async function layoutMenu(page: Page, testId: string) {
  await page.getByTestId("layout-menu-button").click();
  await page.getByTestId(testId).click();
  await expect(page.getByTestId("layout-menu-list")).toBeHidden();
}

async function openAppearance(page: Page) {
  await page.getByTestId("settings-button").click();
  await expect(page.getByTestId("settings-panel")).toBeVisible();
  await page.getByTestId("settings-section-appearance").click();
}

async function closeSettings(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-panel")).toBeHidden();
}

const opened = (page: Page) => page.getByTestId("palette-sidebar").getByTestId("palette-fold");
const folded = (page: Page) => page.getByTestId("palette-sidebar").getByTestId("palette-strip-expand");

test.describe("the Components panel remembers how it was left, and Reset panel layout (#582)", { tag: "@ci" }, () => {
  test("opened fully it opens open next time, and folded it opens folded", async ({ page }) => {
    await openApp(page);
    // A new install starts as the icon strip (the default starting setting).
    await expect(folded(page)).toBeVisible();

    await folded(page).click();
    await expect(opened(page)).toBeVisible();
    await reload(page);
    await expect(opened(page)).toBeVisible();
    await expect(page.getByPlaceholder("Search components…")).toBeVisible();

    await opened(page).click();
    await expect(folded(page)).toBeVisible();
    await reload(page);
    await expect(folded(page)).toBeVisible();
    await expect(page.getByPlaceholder("Search components…")).toHaveCount(0);

    // The setting is reworded as how the panel starts, and was never changed.
    await openAppearance(page);
    await expect(page.locator('label[for="setting-components-start"]')).toContainText("How the panel starts");
    await expect(page.locator('label[for="setting-components-start"]')).toContainText("After that it opens however you left it.");
    await closeSettings(page);
    expect(await page.evaluate((k) => localStorage.getItem(k), START_KEY)).toBeNull();
  });

  test("Layout ▸ Reset panel layout returns the defaults, says so, and its Undo puts them back", async ({ page }) => {
    await page.addInitScript(([sizesKey, dockKey]) => {
      if (sessionStorage.getItem("seeded") === null) {
        localStorage.setItem(sizesKey, JSON.stringify([500, 700]));
        // The Inspector panel docked on the right (#578): the reset puts it back at the bottom.
        localStorage.setItem(dockKey, "right");
        sessionStorage.setItem("seeded", "1");
      }
    }, [OUTER_SIZES_KEY, DOCK_KEY]);
    await openApp(page);
    await page.getByTestId("layout-menu-button").click();
    await page.getByTestId("view-menu-layouts").click(); // View ▸ Layouts (#712)
    await page.getByTestId("layout-menu-preset-everything").click();
    await expectPanels(page, EVERYTHING);
    await expect(page.getByTestId("bottom-panel-dock")).toHaveAttribute("data-dock", "right");

    await layoutMenu(page, "layout-menu-reset-panels");
    await expectPanels(page, GRAPH_ONLY);
    const notice = page.getByTestId("notification-message").filter({ hasText: "Panel layout reset" });
    await expect(notice).toContainText(
      "Panel layout reset: the graph alone at the default sizes, the Legend in the top-left corner, and the Components panel folded to the icon strip.",
    );
    expect(await page.evaluate((k) => localStorage.getItem(k), OUTER_SIZES_KEY)).toBeNull();
    expect(await page.evaluate((k) => localStorage.getItem(k), DOCK_KEY)).toBeNull();

    // The notice's Undo puts every panel back as it was, on the right again.
    await page.getByTestId("reset-panel-layout-undo").click();
    await expectPanels(page, EVERYTHING);
    expect(await page.evaluate((k) => localStorage.getItem(k), OUTER_SIZES_KEY)).toBe("[500,700]");
    await expect(page.getByTestId("bottom-panel-dock")).toHaveAttribute("data-dock", "right");
    expect(await page.evaluate((k) => localStorage.getItem(k), DOCK_KEY)).toBe("right");

    // Reset again, and a reload starts as a new install would.
    await layoutMenu(page, "layout-menu-reset-panels");
    await expectPanels(page, GRAPH_ONLY);
    await reload(page);
    await expectPanels(page, GRAPH_ONLY);
    // Shown again, the Inspector panel is at the bottom.
    await page.getByTestId("layout-menu-button").click();
    await page.getByTestId("view-menu-layouts").click(); // View ▸ Layouts (#712)
    await page.getByTestId("layout-menu-preset-everything").click();
    await expect(page.getByTestId("bottom-panel-dock")).toHaveAttribute("data-dock", "bottom");
  });

  test("after a reset the panel starts as its starting setting says", async ({ page }) => {
    await openApp(page);
    // Starts open: chosen in Settings (which shows it at once), then folded and remembered folded.
    await openAppearance(page);
    await page.getByTestId("setting-components-start").selectOption("open");
    await closeSettings(page);
    await expect(opened(page)).toBeVisible();
    await opened(page).click();
    await reload(page);
    await expect(folded(page)).toBeVisible();

    // The button in Settings ▸ Appearance ▸ Panels is the same action.
    await openAppearance(page);
    await page.getByTestId("setting-reset-panel-layout").click();
    await closeSettings(page);
    await expect(opened(page)).toBeVisible();
    await expect(page.getByTestId("notification-message").filter({ hasText: "Panel layout reset" })).toContainText(
      "the Components panel open.",
    );
    await reload(page);
    await expect(opened(page)).toBeVisible();

    // Starts as the strip: open it, reset, and it is the strip again.
    await openAppearance(page);
    await page.getByTestId("setting-components-start").selectOption("strip");
    await closeSettings(page);
    await folded(page).click();
    await expect(opened(page)).toBeVisible();
    await layoutMenu(page, "layout-menu-reset-panels");
    await expect(folded(page)).toBeVisible();
    await reload(page);
    await expect(folded(page)).toBeVisible();
  });
});
