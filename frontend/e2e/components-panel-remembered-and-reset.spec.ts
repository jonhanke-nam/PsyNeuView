/**
 * The Components panel starts as its setting says at every launch, and
 * Reset panels (#582, #858).
 *
 * Open or folded during a session, the panel starts next time as Settings ▸
 * Appearance ▸ Components panel ▸ "How the panel starts" says: closed, as
 * the icon strip, by default (#858). Reset panels (View ▸ Panels ▸ Reset panels, or the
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

// The seeded key makes this profile look like an existing user, who would
// be told once that the show_graph tab is now a developer setting (#856); this is about the panels.
const SHOW_GRAPH_NOTICE_KEY = "psyneuview.bottomTabs.showGraphNotice";
// ...and that the ⚙ Settings button is now hidden (#936). Its note comes up
// 1.5 s after the page, over the panels, and a panel under it reads hidden.
const SETTINGS_BUTTON_NOTICE_KEY = "psyneuview.toolbar.settingsButtonNotice";

test.beforeEach(async ({ page }) => {
  // A first run offers the orientation; this is about the panels.
  await page.addInitScript(
    ([key, noticeKey, gearNoticeKey]) => {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, "never");
      if (localStorage.getItem(noticeKey) === null) localStorage.setItem(noticeKey, "seen");
      if (localStorage.getItem(gearNoticeKey) === null) localStorage.setItem(gearNoticeKey, "seen");
    },
    [ORIENTATION_OFFER_KEY, SHOW_GRAPH_NOTICE_KEY, SETTINGS_BUTTON_NOTICE_KEY] as const,
  );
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
  await page.getByTestId("view-menu-panels").click(); // View ▸ Panels (#607)
  await page.getByTestId(testId).click();
  await expect(page.getByTestId("layout-menu-list")).toBeHidden();
}

async function openAppearance(page: Page) {
  // PsyNeuView ▾ ▸ Settings…: this spec doesn't use the harness that shows the ⚙ (#936).
  await page.getByTestId("app-menu-button").click();
  await page.getByTestId("app-menu-settings").click();
  await expect(page.getByTestId("settings-panel")).toBeVisible();
  await page.getByTestId("settings-section-appearance").click();
}

async function closeSettings(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-panel")).toBeHidden();
}

const opened = (page: Page) => page.getByTestId("palette-sidebar").getByTestId("palette-fold");
const folded = (page: Page) => page.getByTestId("palette-sidebar").getByTestId("palette-strip-expand");

test.describe("the Components panel starts as its setting says, and Reset panels (#582, #858)", { tag: "@ci" }, () => {
  test("opened during a session, it starts closed again at the next launch (#858)", async ({ page }) => {
    await openApp(page);
    // A fresh launch starts as the icon strip (the default starting setting).
    await expect(folded(page)).toBeVisible();

    await folded(page).click();
    await expect(opened(page)).toBeVisible();
    await expect(page.getByPlaceholder("Search components…")).toBeVisible();
    await reload(page);
    await expect(folded(page)).toBeVisible();
    await expect(page.getByPlaceholder("Search components…")).toHaveCount(0);

    // The setting says it decides every launch, and was never changed.
    await openAppearance(page);
    await expect(page.locator('label[for="setting-components-start"]')).toContainText("How the panel starts");
    await expect(page.locator('label[for="setting-components-start"]')).toContainText("Every time PsyNeuView");
    await expect(page.getByTestId("setting-components-start").locator("option:checked")).toHaveText("Closed (icon strip) (default)");
    await closeSettings(page);
    expect(await page.evaluate((k) => localStorage.getItem(k), START_KEY)).toBeNull();
  });

  test("View ▸ Panels ▸ Reset panels returns the defaults, says so, and its Undo puts them back", async ({ page }) => {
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
    await page.getByTestId("view-menu-panels").click(); // View ▸ Panels (#607)
    await page.getByTestId("layout-menu-preset-everything").click();
    await expectPanels(page, EVERYTHING);
    await expect(page.getByTestId("bottom-panel-dock")).toHaveAttribute("data-dock", "right");

    await layoutMenu(page, "layout-menu-reset-panels");
    await expectPanels(page, GRAPH_ONLY);
    const notice = page.getByTestId("notification-message").filter({ hasText: "Panels reset" });
    await expect(notice).toContainText(
      "Panels reset: the graph alone at the default sizes, the Legend in the top-left corner, and the Components panel folded to the icon strip.",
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
    // Shown again, the tabs panel is at the bottom.
    await page.getByTestId("layout-menu-button").click();
    await page.getByTestId("view-menu-panels").click(); // View ▸ Panels (#607)
    await page.getByTestId("layout-menu-preset-everything").click();
    await expect(page.getByTestId("bottom-panel-dock")).toHaveAttribute("data-dock", "bottom");
  });

  test("after a reset the panel starts as its starting setting says", async ({ page }) => {
    await openApp(page);
    // Starts open: chosen in Settings (which shows it at once); folded, it
    // still starts open at the next launch (#858).
    await openAppearance(page);
    await page.getByTestId("setting-components-start").selectOption("open");
    await closeSettings(page);
    await expect(opened(page)).toBeVisible();
    await opened(page).click();
    await expect(folded(page)).toBeVisible();
    await reload(page);
    await expect(opened(page)).toBeVisible();
    await opened(page).click();
    await expect(folded(page)).toBeVisible();

    // The button in Settings ▸ Appearance ▸ Panels is the same action.
    await openAppearance(page);
    await page.getByTestId("setting-reset-panel-layout").click();
    await closeSettings(page);
    await expect(opened(page)).toBeVisible();
    await expect(page.getByTestId("notification-message").filter({ hasText: "Panels reset" })).toContainText(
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
