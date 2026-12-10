/**
 * A walkthrough step inside the File menu (the Open menu until #712) opens
 * the menu again (#170), and File ▸ Open too for a catalog.
 *
 * "Opening a model" opens the Open menu in step 1 and walks down its items.
 * Once the menu closed (Escape, a click elsewhere), step 2 narrated New Model
 * with nothing on screen to point at. Its steps now name the menu
 * (`within: open-menu`), and the walkthrough reopens it.
 */
import { readOnlyTest as test, expect } from "./test-base";

test.describe("Walkthrough steps inside a menu", { tag: "@ci" }, () => {
  test("the Open menu reopens under New Model, after Escape and after a click elsewhere", async ({ page }) => {
    await page.goto("/?tour=orientation-open");
    const bar = page.getByTestId("tour-bar");
    await expect(bar).toContainText("step 1 of", { timeout: 30_000 });
    await page.getByTestId("open-menu").click();
    await page.getByTestId("tour-continue").click(); // a finished step waits for Next (#569)
    await expect(bar).toContainText("step 2 of", { timeout: 10_000 });

    const list = page.getByTestId("open-menu-list");
    const item = page.getByTestId("open-menu-new-model");
    const ring = page.getByTestId("tour-highlight");
    /** The ring sits on New Model: within a few pixels of it on every side. */
    const ringOnItem = async () => {
      await expect(item).toBeVisible({ timeout: 5_000 });
      await expect
        .poll(async () => {
          const r = await ring.boundingBox();
          const g = await item.boundingBox();
          if (!r || !g) return Infinity;
          return Math.max(
            Math.abs(r.x - g.x),
            Math.abs(r.y - g.y),
            Math.abs(r.x + r.width - (g.x + g.width)),
            Math.abs(r.y + r.height - (g.y + g.height)),
          );
        })
        .toBeLessThan(16);
    };
    await ringOnItem();

    await page.keyboard.press("Escape");
    await expect(list).toBeVisible({ timeout: 5_000 });
    await ringOnItem();

    // A click well away from the menu and the walkthrough bar.
    const toolbar = (await page.getByTestId("open-menu").boundingBox())!;
    await page.mouse.click(20, toolbar.y + toolbar.height + 120);
    await expect(list).toBeVisible({ timeout: 5_000 });
    await ringOnItem();
    await expect(bar).toContainText("step 2 of");
  });

  test("a catalog step reopens File and then File ▸ Open (#712)", async ({ page }) => {
    await page.goto("/?tour=orientation-open");
    const bar = page.getByTestId("tour-bar");
    await expect(bar).toContainText("step 1 of", { timeout: 30_000 });
    await page.getByTestId("open-menu").click();
    // Steps 2 and 3 are New Model and Open from path, in File itself; step 4
    // is My Project Folder, a catalog in File ▸ Open.
    await page.getByTestId("tour-continue").click(); // a finished step waits for Next (#569)
    await expect(bar).toContainText("step 2 of", { timeout: 10_000 });
    for (const n of [3, 4]) {
      await page.getByTestId("tour-next").click();
      await expect(bar).toContainText(`step ${n} of`, { timeout: 10_000 });
    }
    const header = page.getByTestId("open-menu-section-myModels");
    await expect(header).toBeVisible({ timeout: 5_000 });

    // Escape closes the submenu, then the menu; the walkthrough opens both again.
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(header).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId("file-menu-open-list")).toBeVisible();
    await expect(bar).toContainText("step 4 of");
  });
});
