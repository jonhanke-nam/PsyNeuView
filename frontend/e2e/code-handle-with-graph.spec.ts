/**
 * The code editor's fold tab (‹) sits with the graph (#933).
 *
 * Centred on the graph's part of its divider, from the top bar to the bottom
 * panel's top edge, so it moves with that edge, never overlaps it or its ⌄
 * tab, and still folds and restores the editor. With Settings ▸ Appearance ▸
 * Panels ▸ Code editor handle at "Middle of the window", it stays in the
 * middle of the whole divider until the edge comes near, then sits in the
 * middle of the longer piece.
 */
import type { Locator, Page } from "@playwright/test";
import { readOnlyTest as test, expect } from "./test-base";

type Box = { x: number; y: number; width: number; height: number };

async function openStroop(page: Page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("file-menu-open").click();
  await page.getByText("Stroop").first().click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
}

const box = async (l: Locator) => (await l.boundingBox())! as Box;
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Drag the bottom panel's top edge so it sits at `y` on screen. */
async function moveEdgeTo(page: Page, y: number) {
  const line = page.getByTestId("bottom-panel-handle").getByRole("separator");
  const l = await box(line);
  const [x, y0] = [l.x + l.width / 3, l.y + l.height / 2];
  await page.mouse.move(x, y0);
  await page.mouse.down();
  for (let i = 1; i <= 5; i++) await page.mouse.move(x, y0 + ((y - y0) * i) / 5);
  await page.mouse.up();
}

async function measure(page: Page) {
  const tab = await box(page.getByTestId("code-pane-toggle"));
  const line = await box(page.getByTestId("code-pane-handle").getByRole("separator"));
  const edge = (await box(page.locator("#pnv-pane-bottom"))).y;
  const bottomTab = await box(page.getByTestId("bottom-panel-collapse"));
  const bottomLine = await box(page.getByTestId("bottom-panel-handle").getByRole("separator"));
  return { tab, line, edge, bottomTab, bottomLine, centre: tab.y + tab.height / 2 };
}

test.describe("the code editor's ‹ sits with the graph (#933)", { tag: "@ci" }, () => {
  test("default: it follows the bottom panel's edge, never overlaps it, and still folds", async ({ page }) => {
    await openStroop(page);
    const top = (await measure(page)).line.y;
    const bottom = top + (await measure(page)).line.height;
    // From low to high, across the middle of the window.
    for (const f of [0.8, 0.55, 0.45, 0.3]) {
      await moveEdgeTo(page, top + (bottom - top) * f);
      await expect
        .poll(async () => {
          const m = await measure(page);
          return Math.abs(m.centre - (m.line.y + m.edge) / 2);
        }, { message: `centred on the graph's part at ${f}` })
        .toBeLessThanOrEqual(2);
      const m = await measure(page);
      expect(overlaps(m.tab, m.bottomTab), "not over the bottom panel's tab").toBe(false);
      expect(overlaps(m.tab, m.bottomLine), "not over the bottom panel's edge").toBe(false);
    }
    const tab = page.getByTestId("code-pane-toggle");
    await tab.click();
    await expect(tab).toHaveAttribute("aria-expanded", "false");
    await tab.click();
    await expect(tab).toHaveAttribute("aria-expanded", "true");
  });

  test("Middle of the window: in the middle, stepping aside when the edge comes near", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("psyneuview.layout.codeHandlePlace", "window"));
    await openStroop(page);
    const m0 = await measure(page);
    const middle = m0.line.y + m0.line.height / 2;
    await moveEdgeTo(page, m0.line.y + m0.line.height * 0.85);
    await expect.poll(async () => Math.abs((await measure(page)).centre - middle)).toBeLessThanOrEqual(2);
    // The edge just below the middle: the ‹ moves to the middle of the top piece.
    await moveEdgeTo(page, middle + 20);
    await expect
      .poll(async () => {
        const m = await measure(page);
        return Math.abs(m.centre - (m.line.y + m.edge) / 2);
      })
      .toBeLessThanOrEqual(2);
    const m = await measure(page);
    expect(overlaps(m.tab, m.bottomLine)).toBe(false);
    expect(overlaps(m.tab, m.bottomTab)).toBe(false);
  });
});
