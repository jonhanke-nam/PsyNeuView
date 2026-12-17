/**
 * The Components panel's read-only box (#767).
 *
 * A yellow note used to sit in the panel all the time a read-only model was
 * open. Now the greyed components say nothing can be added, and the code
 * editor's box (read-only-box.spec.ts) appears here too when someone tries:
 *
 *  - for every reason a model can be read only, with that reason and the
 *    button that helps, and pressing the button does it: a locked model offers
 *    Unlock, not a copy;
 *  - by a click, a drag, or Enter or Space, in the open panel, a strip menu
 *    and the strip's own shortcuts;
 *  - never for opening menus, folding groups, searching or starring, and never
 *    in a model that can be edited;
 *  - over the list, so no row moves, and never over the component tried;
 *  - read out, reached with Tab, and closed with × or Escape, back to the
 *    component.
 *
 * With PNV_READ_ONLY_BOX_SHOTS set to a folder, it saves a picture of each.
 */
import { mkdirSync, readFileSync } from "fs";
import path from "path";
import type { Locator, Page } from "@playwright/test";
import { mutatingTest as test, expect } from "./test-base";
import { declareInstall, openModelFromPath } from "./pnl-install";
import { READ_ONLY_REASONS, locked } from "./readOnlyBox";

const box = (page: Page) => page.getByTestId("palette-read-only-box");
const row = (page: Page, type: string) => page.locator(`[data-testid="palette-item"][data-type="${type}"]`).first();
const pick = (item: Locator) => item.getByTestId("palette-item-pick");
const NOTE = /This model is read.only/;

async function open(page: Page, model: string, start: "open" | "strip" = "open", extra: Record<string, string> = {}) {
  await page.addInitScript(
    ([start, extra]) => {
      localStorage.setItem("psyneuview.components.start", start);
      for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
    },
    [start, extra] as const,
  );
  await openModelFromPath(page, model);
  await expect(page.getByTestId("palette-sidebar")).toHaveAttribute("data-read-only", "true");
  await expect(box(page)).toHaveCount(0);
  await expect(page.getByTestId("palette-sidebar")).not.toContainText(NOTE);
}

/** Every component's place in the list, so a box that pushed them shows. */
const places = (page: Page) =>
  page.getByTestId("palette-item").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));

async function clearOf(page: Page, item: Locator) {
  const [b, r] = [(await box(page).boundingBox())!, (await item.boundingBox())!];
  return b.y >= r.y + r.height || r.y >= b.y + b.height || b.x >= r.x + r.width;
}

async function shot(page: Page, name: string) {
  const dir = process.env.PNV_READ_ONLY_BOX_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await expect(page.getByTestId("notification")).toHaveCount(0, { timeout: 15_000 });
  await page.screenshot({ path: path.join(dir, `${name}.png`) });
}

test.describe("the Components panel's read-only box (#767)", { tag: "@ci" }, () => {
  test.afterEach(async ({ page }) => {
    await declareInstall(page, null);
  });

  for (const r of READ_ONLY_REASONS) {
    test(`${r.name}: hidden until you add, then says why and offers what helps`, async ({ page }) => {
      test.setTimeout(180_000);
      const model = await r.model(page);
      const onDisk = readFileSync(model, "utf8");
      await open(page, model);
      const name = `panel-${r.reason}-${r.name.split(" ").pop()!.toLowerCase()}`;
      await page.getByPlaceholder("Search components…").fill("TransferMechanism");
      const item = row(page, "TransferMechanism");
      await expect(item).toBeVisible();
      await shot(page, `${name}-1-before`);

      const announcement = page.getByTestId("palette-read-only-announcement");
      await expect(announcement).toHaveRole("status");
      await expect(announcement).toBeEmpty();
      const before = await places(page);
      await item.click();
      await expect(box(page)).toHaveAttribute("data-reason", r.reason);
      await expect(announcement).toContainText("This model is read only.");
      await expect(announcement).toContainText(r.says);
      expect(await places(page), "no component moved").toEqual(before);
      expect(await clearOf(page, item)).toBe(true);
      await shot(page, `${name}-2-after-a-click`);
      // Nothing was picked up, and it is said once.
      await expect(page.getByTestId("place-component-hint")).toHaveCount(0);
      await expect(page.getByTestId("notification").filter({ hasText: NOTE })).toHaveCount(0);

      await box(page).getByRole("button", { name: r.button, exact: true }).click();
      await expect(box(page)).toHaveCount(0);
      if (r.button === "Save a copy as…") {
        await expect(page.getByTestId("save-copy-dialog")).toBeVisible();
      } else {
        // Now it can be added, starting from where the keyboard was left.
        await expect(page.getByTestId("palette-sidebar")).not.toHaveAttribute("data-read-only", "true");
        await expect(pick(item)).toBeFocused();
        await item.click();
        await expect(page.getByTestId("place-component-hint")).toBeVisible();
        await expect(box(page)).toHaveCount(0);
      }
      expect(readFileSync(model, "utf8")).toBe(onDisk);
    });
  }

  test("a click, a drag, Enter and Space bring it up, in the panel, a strip menu and the strip", async ({ page }) => {
    test.setTimeout(180_000);
    const drag = async (item: Locator) => {
      const b = (await item.boundingBox())!;
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width / 2 + 200, b.y + b.height / 2 + 20, { steps: 6 });
      await expect(box(page)).toBeVisible();
      await page.mouse.up();
    };
    const key = (k: string, on: (item: Locator) => Locator) => async (item: Locator) => {
      await on(item).focus();
      await page.keyboard.press(k);
    };
    const tryAll = async (item: Locator, on: (item: Locator) => Locator) => {
      const ways: [string, (item: Locator) => Promise<unknown>][] = [
        ["a click", (i) => i.click()],
        ["a drag", drag],
        ["Enter", key("Enter", on)],
        ["Space", key("Space", on)],
      ];
      for (const [name, tryIt] of ways) {
        await test.step(name, async () => {
          await expect(box(page)).toHaveCount(0);
          await tryIt(item);
          await expect(box(page), name).toBeVisible();
          expect(await clearOf(page, item), `${name}: the component stays in view`).toBe(true);
          await expect(page.getByTestId("place-component-hint")).toHaveCount(0);
          await page.getByTestId("palette-read-only-box-dismiss").click();
          await expect(box(page)).toHaveCount(0);
          await expect(on(item)).toBeFocused();
        });
      }
    };

    const model = await locked(page);
    await open(page, model, "strip", {
      psyneuview_palette_favorites: JSON.stringify(["TransferMechanism"]),
      "psyneuview.components.stripShortcuts": "true",
    });
    await test.step("the strip's shortcut", () => tryAll(page.locator('[data-shortcut="favourite"]'), (i) => i));
    await shot(page, "strip");
    await page.locator('[data-shortcut="favourite"]').click();
    await shot(page, "strip-after-a-click");
    await page.keyboard.press("Escape");

    const category = page.locator('[data-testid="palette-category"][data-category="mechanisms"]');
    await category.click();
    const menu = page.getByTestId("palette-compact-flyout");
    const inMenu = menu.getByTestId("palette-item");
    await menu.locator("[data-tree-group] > button").first().click(); // unfold a group
    await expect(inMenu.first()).toBeVisible();
    await expect(menu).not.toContainText(NOTE);
    await test.step("a strip menu, its first component", () => tryAll(inMenu.first(), pick));
    await test.step("a strip menu, its last component", () => tryAll(inMenu.last(), pick));

    await test.step("Escape closes the box first, then the menu", async () => {
      await inMenu.first().click();
      await shot(page, "strip-menu-after-a-click");
      await page.keyboard.press("Escape");
      await expect(box(page)).toHaveCount(0);
      await expect(menu).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
    });

    await page.getByTestId("palette-strip-expand").click();
    await page.getByPlaceholder("Search components…").fill("Mechanism");
    await test.step("the open panel", () => tryAll(row(page, "TransferMechanism"), pick));
  });

  test("looking around the panel never does", async ({ page }) => {
    test.setTimeout(180_000);
    await open(page, await locked(page));
    await page.evaluate(() => {
      (window as any).__boxes = 0;
      new MutationObserver(() => {
        if (document.querySelector('[data-testid="palette-read-only-box"]')) (window as any).__boxes += 1;
      }).observe(document.body, { subtree: true, childList: true });
    });
    const palette = page.getByTestId("palette-sidebar");
    // Fold a category and open it again.
    const mechanisms = palette.getByRole("button", { name: "Mechanisms", exact: true });
    await mechanisms.click();
    await mechanisms.click();
    await page.getByPlaceholder("Search components…").fill("DDM");
    const item = row(page, "DDM");
    await item.hover();
    await item.getByTestId("palette-fav-star").click();
    await expect(item.getByTestId("palette-fav-star")).toHaveAttribute("data-starred", "true");
    await item.getByTestId("palette-fav-star").click();
    await pick(item).focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Escape");
    // The strip and its menus.
    await page.getByPlaceholder("Search components…").fill("");
    await palette.getByTestId("palette-fold").click();
    await page.locator('[data-testid="palette-category"][data-category="mechanisms"]').click();
    await expect(page.getByTestId("palette-compact-flyout")).toBeVisible();
    await page.keyboard.press("Escape");
    expect(await page.evaluate(() => (window as any).__boxes)).toBe(0);
  });

  test("Tab reaches its button from the component tried, and Shift+Tab goes back", async ({ page }) => {
    test.setTimeout(180_000);
    await open(page, await locked(page));
    await page.getByPlaceholder("Search components…").fill("Mechanism");
    const item = row(page, "TransferMechanism");
    await pick(item).focus();
    await page.keyboard.press("Enter");
    await expect(box(page)).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("palette-read-only-box-unlock")).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(pick(item)).toBeFocused();
    // Escape closes it from its button too, back to the component.
    await page.keyboard.press("Tab");
    await page.keyboard.press("Escape");
    await expect(box(page)).toHaveCount(0);
    await expect(pick(item)).toBeFocused();

    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(box(page)).toHaveCount(0);
    await expect(page.getByTestId("palette-sidebar")).not.toHaveAttribute("data-read-only", "true");
    // Unlocked: the same key now picks it up.
    await expect(pick(item)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("place-component-hint")).toBeVisible();
    await expect(box(page)).toHaveCount(0);
  });
});
