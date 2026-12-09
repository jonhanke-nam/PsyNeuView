/**
 * The model summary line opens and closes in the same place (#638).
 *
 * A user reported that the line under the toolbar ("▸ comp: 2 mechanisms,
 * 1 projections") opened on a click, but could then only be closed from a
 * "collapse" word that appeared at the far right, which also pushed
 * "Watching for changes" along. Now the line's arrow and summary are one
 * toggle (the standard ▸ / ▾ of #418), and nothing at the right moves.
 *
 * Two clicks at one point on the page, without moving the mouse: the first
 * opens the details (▾), the second closes them (▸). The toggle and the
 * file-watch status keep their place and size throughout, and there is no
 * separate collapse control.
 *
 * Screenshots land in `$SHOTS_DIR` when it is set.
 */
import { readOnlyTest as test, expect } from "./test-base";
import type { Page } from "@playwright/test";
import path from "path";
import { fixturePath } from "./fixtures";

async function shot(page: Page, name: string) {
  const dir = process.env.SHOTS_DIR;
  if (dir) await page.screenshot({ path: path.join(dir, `${name}.png`) });
}

const boxes = (page: Page) =>
  page.evaluate(() => {
    const box = (sel: string) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 10) / 10);
    };
    return {
      toggle: box('[data-testid="diagnostics-toggle"]'),
      watching: box('[data-testid="sync-indicator"]'),
      notices: box('[data-testid="status-bar-notices"]'),
    };
  });

test("one click on the summary line opens it, a second at the same point closes it, and nothing at the right moves", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(fixturePath("two_mech_projection"));
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });

  const toggle = page.getByTestId("diagnostics-toggle");
  const details = page.getByTestId("diagnostics-details");
  const arrow = toggle.locator("[data-disclosure-arrow]").first();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(arrow).toHaveAttribute("data-open", "false");
  await expect(page.getByTestId("sync-indicator")).toBeVisible();
  const closed = await boxes(page);
  expect(closed.toggle).not.toBeNull();
  expect(closed.watching).not.toBeNull();
  await shot(page, "638-1-closed");

  // A point on the summary's words, clicked twice without moving.
  const t = (await toggle.boundingBox())!;
  const at = { x: t.x + 40, y: t.y + t.height / 2 };

  await page.mouse.click(at.x, at.y);
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(arrow).toHaveAttribute("data-open", "true");
  await expect(details).toBeVisible();
  await expect(details).toContainText("Model Diagnostics");
  // The only control that closes it is the toggle itself.
  await expect(page.getByRole("button", { name: /^collapse$/i })).toHaveCount(0);
  expect(await boxes(page), "open: the toggle and the right-hand items have not moved").toEqual(closed);
  await shot(page, "638-2-open");

  await page.mouse.click(at.x, at.y);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(arrow).toHaveAttribute("data-open", "false");
  await expect(details).toHaveCount(0);
  expect(await boxes(page), "closed again: nothing has moved").toEqual(closed);

  // The keyboard does the same, from the same control.
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});
