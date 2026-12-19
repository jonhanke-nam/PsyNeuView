/**
 * Everything developer mode adds says so (#1291).
 *
 * With developer mode on: a Developer indicator in the toolbar; the Open
 * menu's catalogs under development and its Developer / Tests entry have
 * purple names (#856: menu items get a purple label, not the badge), a
 * tooltip starting "Developer:" and a name read with ", developer"; Settings'
 * developer-only groups carry the Developer badge. A catalog the user
 * switched on in Settings is shown for a different reason and is not marked.
 * With developer mode off, none of that is visible. The indicator's menu
 * turns the mode off, and opens Settings at its Developer section.
 */
import { readOnlyTest as test, expect, SHOWN_DEV_SECTIONS_KEY } from "./test-base";

type Page = import("@playwright/test").Page;

const DEV_MODE_KEY = "psyneuview_ui_prefs_developerMode";

/** The developer purple, as the page draws it. */
function developerPurple(page: Page): Promise<string> {
  return page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--pnv-developer)";
    document.body.appendChild(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    return c;
  });
}

async function openMenu(page: Page) {
  await page.getByTestId("open-menu").click();
  // The catalogs are in File ▸ Open (#712).
  await page.getByTestId("file-menu-open").click();
}

test.describe("developer mode is marked", { tag: "@ci" }, () => {
  test.beforeEach(async ({ page }) => {
    // The shared fixture switches the catalogs under development on; start
    // from a regular user's state instead.
    await page.addInitScript((key) => localStorage.removeItem(key), SHOWN_DEV_SECTIONS_KEY);
  });

  test("off: no indicator, no badges, no developer-only items", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("app-toolbar")).toBeVisible();
    await expect(page.getByTestId("developer-mode-indicator")).toHaveCount(0);
    await openMenu(page);
    await expect(page.getByTestId("open-menu-dev-tests")).toHaveCount(0);
    await expect(page.getByTestId("developer-badge")).toHaveCount(0);
    // No purple developer names in the menu (the bottom panel's show_graph
    // tab, which the harness turns on, is a developer's setting of its own, #856).
    await expect(page.locator('span[data-developer="true"]')).toHaveCount(0);
  });

  test("on: the indicator shows, dev-only sections and the Tests entry have purple names", async ({ page }) => {
    await page.addInitScript((key) => localStorage.setItem(key, "true"), DEV_MODE_KEY);
    await page.goto("/");
    const indicator = page.getByTestId("developer-mode-indicator");
    await expect(indicator).toBeVisible();
    await expect(indicator).toHaveText("Developer");

    await openMenu(page);
    const purple = await developerPurple(page);
    const tests = page.getByTestId("open-menu-dev-tests");
    const testsLabel = tests.locator('[data-developer="true"]');
    await expect(testsLabel).toBeVisible();
    expect(await testsLabel.evaluate((el) => getComputedStyle(el).color)).toBe(purple);
    await expect(tests).toHaveAttribute("data-tip", /^Developer: /);
    await expect(tests).toHaveAccessibleName(/Developer \/ Tests…\s*, developer/);
    for (const [id, name] of [["demos", /Demo Models/], ["references", /Reference Models/]] as const) {
      const header = page.getByRole("button", { name });
      const label = header.locator('[data-developer="true"]');
      await expect(label).toBeVisible();
      expect(await label.evaluate((el) => getComputedStyle(el).color)).toBe(purple);
      await expect(header).toHaveAccessibleName(new RegExp(`${name.source}[^,]*, developer`));
      await expect(page.getByTestId(`open-menu-section-${id}`)).toHaveAttribute("data-tip", /^Developer: /);
    }
    // Menus carry no badge now: it is for Settings rows and headings.
    await expect(tests.getByTestId("developer-badge")).toHaveCount(0);
    for (const id of ["demos", "references"]) {
      await expect(page.getByTestId(`open-menu-section-${id}`).getByTestId("developer-badge")).toHaveCount(0);
    }
    // The everyday sections are not marked.
    await expect(page.getByRole("button", { name: /My Project Folder/ }).locator('[data-developer="true"]')).toHaveCount(0);
    await expect(page.getByRole("button", { name: /PsyNeuLink Library/ }).locator('[data-developer="true"]')).toHaveCount(0);
  });

  test("a catalog the user switched on in Settings is not marked, even with developer mode on", async ({ page }) => {
    await page.addInitScript((key) => localStorage.setItem(key, "true"), DEV_MODE_KEY);
    await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify(["demos"])), SHOWN_DEV_SECTIONS_KEY);
    await page.goto("/");
    await openMenu(page);
    await expect(page.getByRole("button", { name: /Demo Models/ }).locator('[data-developer="true"]')).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Reference Models/ }).locator('[data-developer="true"]')).toBeVisible();
  });

  test("Settings: the developer-only settings carry the badge; the sidebar says (advanced) instead", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("settings-button").click();
    const developerTab = page.getByTestId("settings-section-developer");
    await expect(developerTab).toHaveText("Developer (advanced)");
    await expect(page.getByTestId("settings-sidebar").getByTestId("developer-badge")).toHaveCount(0);
    await developerTab.click();
    const badge = page.getByTestId("settings-group-pnl-install").getByTestId("developer-badge");
    await expect(badge).toBeVisible();
    await expect(badge).toHaveAttribute("data-audience", "developers");
  });

  test("the indicator's menu turns developer mode off, and opens Settings at Developer", async ({ page }) => {
    await page.addInitScript((key) => localStorage.setItem(key, "true"), DEV_MODE_KEY);
    await page.goto("/");
    const indicator = page.getByTestId("developer-mode-indicator");

    await indicator.click();
    await page.getByTestId("developer-mode-settings").click();
    await expect(page.getByTestId("settings-content-developer")).toBeVisible();
    await expect(page.getByTestId("setting-developer-mode")).toBeChecked();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-panel")).toHaveCount(0);

    await indicator.click();
    await page.getByTestId("developer-mode-turn-off").click();
    await expect(indicator).toHaveCount(0);
    await openMenu(page);
    await expect(page.getByTestId("open-menu-dev-tests")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Demo Models/ })).toBeHidden();
    // And the one control agrees.
    await page.getByTestId("open-menu").click();
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-section-developer").click();
    await expect(page.getByTestId("setting-developer-mode")).not.toBeChecked();
  });
});
