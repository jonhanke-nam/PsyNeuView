/**
 * #936: Settings ▸ Appearance ▸ Toolbar ▸ Show Settings button (⚙), off by
 * default (owner, 2026-12-20). PsyNeuView ▾ ▸ Settings… always opens
 * Settings. An existing user is told once, with OK and "Keep the ⚙ button";
 * a new install sees neither the gear nor the note.
 *
 * #937: the bottom panel's tabs read Inspect and Execute; their test ids keep
 * the code names (tab-inspector, tab-execution).
 */
import { readOnlyTest as test, expect, SETTINGS_BUTTON_KEY, SETTINGS_BUTTON_NOTICE_KEY } from "./test-base";
import type { Page } from "@playwright/test";

const stored = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key);

async function openSettingsFromMenu(page: Page) {
  await page.getByTestId("app-menu-button").click();
  await page.getByTestId("app-menu-settings").click();
  await expect(page.getByTestId("settings-panel")).toBeVisible();
}

test.describe("the ⚙ Settings button (#936)", { tag: "@ci" }, () => {
  test("a new install has no gear and no note; the setting brings it back, remembered", async ({ page }) => {
    // Nothing of PsyNeuView's saved yet, on the first load only.
    await page.addInitScript(() => {
      if (sessionStorage.getItem("pnv-936-new")) return;
      sessionStorage.setItem("pnv-936-new", "1");
      localStorage.clear();
    });
    await page.goto("/");
    // A new install is offered the orientation first; decline it.
    await page.getByTestId("orientation-offer-never").click({ timeout: 15_000 });
    await expect(page.getByTestId("app-menu-button")).toBeVisible();
    const gear = page.getByTestId("settings-button");
    await expect(gear).toHaveCount(0);
    expect(await stored(page, SETTINGS_BUTTON_NOTICE_KEY)).toBe("none");

    await openSettingsFromMenu(page);
    await page.getByTestId("settings-section-appearance").click();
    const box = page.getByTestId("setting-settings-button");
    await expect(box).not.toBeChecked();
    await box.check();
    await expect(gear).toBeVisible();
    // No ▾: it opens Settings at once.
    await expect(gear).toHaveText("⚙");
    await page.keyboard.press("Escape");

    await page.reload();
    await expect(gear).toBeVisible();
    await gear.click();
    await expect(page.getByTestId("settings-panel")).toBeVisible();
    await page.getByTestId("settings-section-appearance").click();
    await box.uncheck();
    await expect(gear).toHaveCount(0);
    await expect(page.getByTestId("settings-button-notice")).toHaveCount(0);
  });

  test("an existing user is told once; Keep the ⚙ button brings it back and is remembered", async ({ page }) => {
    // An existing user's first start of this version: PsyNeuView's settings are
    // there (the harness's), the gear's setting and its note not yet.
    await page.addInitScript(
      ([buttonKey, noticeKey]) => {
        if (sessionStorage.getItem("pnv-936-seeded")) return;
        sessionStorage.setItem("pnv-936-seeded", "1");
        localStorage.removeItem(buttonKey);
        localStorage.removeItem(noticeKey);
      },
      [SETTINGS_BUTTON_KEY, SETTINGS_BUTTON_NOTICE_KEY] as const,
    );
    await page.goto("/");
    const gear = page.getByTestId("settings-button");
    const notice = page.getByTestId("settings-button-notice");
    await expect(notice).toBeVisible({ timeout: 15_000 });
    await expect(gear).toHaveCount(0);
    await expect(page.getByTestId("settings-button-notice-text")).toContainText(
      "The ⚙ Settings button is now hidden to keep the toolbar simple. Settings… is in the PsyNeuView ▾ menu",
    );

    await page.getByTestId("settings-button-notice-keep").click();
    await expect(notice).toHaveCount(0);
    await expect(gear).toBeVisible();
    expect(await stored(page, SETTINGS_BUTTON_NOTICE_KEY)).toBe("seen");

    await page.reload();
    await expect(gear).toBeVisible();
    await page.waitForTimeout(2500);
    await expect(notice).toHaveCount(0);
  });
});

test("the bottom panel's tabs read Inspect and Execute (#937)", { tag: "@ci" }, async ({ page }) => {
  await page.goto("/");
  const bar = page.locator('[data-pnv-where="Bottom tabs"]');
  await expect(bar.getByTestId("tab-inspector")).toHaveText("Inspect");
  await expect(bar.getByTestId("tab-execution")).toHaveText("Execute");
  // A tab, not a Run button: its tooltip says what's in it.
  await expect(bar.getByTestId("tab-execution")).toHaveAttribute("data-tip", "Execute tab: run settings, results and stepping");
  await expect(bar.getByText("Inspector", { exact: true })).toHaveCount(0);
  await expect(bar.getByText("Execution", { exact: true })).toHaveCount(0);
});
