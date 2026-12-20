/**
 * Panel-edge tabs are centred on their edge and hang off the panel (#530).
 *
 * The owner asked for every panel-edge handle (the code editor, the bottom
 * panel, the Components panel) to sit at the middle of its panel's edge, on
 * the outside, on the side the panel expands into, like a tab attached to
 * the panel's frame. This reads where the browser draws each tab, open and
 * collapsed: centred on the edge within 2px, outside the panel's box, and
 * on top where it is drawn (not hidden under the canvas). The code editor's
 * tab is centred on the graph's part of its edge, above the bottom panel
 * (#933).
 */
import type { Locator, Page } from "@playwright/test";
import { readOnlyTest as test, expect } from "./test-base";

type Box = { x: number; y: number; width: number; height: number };

async function openStroop(page: Page) {
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("file-menu-open").click(); // the catalogs are in File ▸ Open (#712)
  await page.getByText("Stroop").first().click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
}

/** The element's box, even when it is collapsed and hidden. */
async function rect(page: Page, selector: string): Promise<Box> {
  return page.evaluate((sel) => {
    const r = document.querySelector(sel)!.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, selector);
}

/** The tab is the topmost thing at its own centre: drawn above the canvas. */
async function expectOnTop(tab: Locator) {
  const t = (await tab.boundingBox())!;
  const id = await tab.getAttribute("data-testid");
  const hit = await tab.page().evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest("button")?.getAttribute("data-testid") ?? null,
    { x: t.x + t.width / 2, y: t.y + t.height / 2 },
  );
  expect(hit, "the tab is on top at its centre").toBe(id);
}

/**
 * A tab on a vertical edge at `edgeX`, hanging off to the right of a panel
 * whose box is `panel`: centred top to bottom on the panel, and outside it.
 * The Components panel's tab overlaps the panel's own 1px border, where its
 * line is drawn, so one pixel is allowed.
 */
async function expectHangsRight(tab: Locator, panel: Box) {
  const t = (await tab.boundingBox())!;
  expect(Math.abs(t.y + t.height / 2 - (panel.y + panel.height / 2)), "centred top to bottom on the edge").toBeLessThanOrEqual(2);
  expect(t.x, "outside the panel, on its right").toBeGreaterThanOrEqual(panel.x + panel.width - 1);
  expect(t.x, "attached to the edge").toBeLessThanOrEqual(panel.x + panel.width + 1);
  await expectOnTop(tab);
}

/** A tab on a horizontal edge, hanging off the top of a panel: centred left to right, and above it. */
async function expectHangsAbove(tab: Locator, panel: Box) {
  const t = (await tab.boundingBox())!;
  expect(Math.abs(t.x + t.width / 2 - (panel.x + panel.width / 2)), "centred left to right on the edge").toBeLessThanOrEqual(2);
  expect(t.y + t.height, "outside the panel, above it").toBeLessThanOrEqual(panel.y + 0.5);
  expect(t.y + t.height, "attached to the edge").toBeGreaterThanOrEqual(panel.y - 6);
  await expectOnTop(tab);
}

test.describe("panel-edge tabs: centred and hanging off the panel (#530)", { tag: "@ci" }, () => {
  test("the code editor, the bottom panel and the Components panel, open and collapsed", async ({ page }) => {
    await openStroop(page);

    // The code editor: off its right edge, centred on the graph's part of it,
    // from the top bar to the bottom panel's top edge (#933).
    const code = page.getByTestId("code-pane-toggle");
    await expect(code).toHaveAttribute("aria-expanded", "true");
    const graphPart = async (pane: Box): Promise<Box> => {
      const below = await rect(page, "#pnv-pane-bottom");
      return { ...pane, height: below.y - pane.y };
    };
    await expectHangsRight(code, await graphPart(await rect(page, "#pnv-pane-code")));
    await code.click();
    await expect(code).toHaveAttribute("aria-expanded", "false");
    // Collapsed, the editor is a zero-width box on the window's left edge; the tab hangs off it.
    const codeCollapsed = await rect(page, "#pnv-pane-code");
    expect(codeCollapsed.width).toBe(0);
    await expectHangsRight(code, await graphPart(codeCollapsed));
    await code.click();
    await expect(code).toHaveAttribute("aria-expanded", "true");

    // The bottom panel: off its top edge.
    const bottom = page.getByTestId("bottom-panel-collapse");
    await expect(bottom).toHaveAttribute("aria-expanded", "true");
    await expectHangsAbove(bottom, await rect(page, "#pnv-pane-bottom"));
    await bottom.click();
    await expect(bottom).toHaveAttribute("aria-expanded", "false");
    // Collapsed, its edge is the window's foot, and the tab sits in the gutter above it.
    const bottomCollapsed = await rect(page, "#pnv-pane-bottom");
    expect(bottomCollapsed.height).toBe(0);
    await expectHangsAbove(bottom, bottomCollapsed);
    const gutter = (await page.getByTestId("split-inner-gutter").boundingBox())!;
    const b = (await bottom.boundingBox())!;
    expect(b.y).toBeGreaterThanOrEqual(gutter.y - 0.5);
    await bottom.click();
    await expect(bottom).toHaveAttribute("aria-expanded", "true");

    // The Components panel: off its right edge, open in full and as the strip.
    const palette = page.getByTestId("palette-sidebar");
    const fold = palette.getByTestId("palette-fold");
    await expect(fold).toHaveAttribute("aria-expanded", "true");
    await expect.poll(async () => (await palette.boundingBox())!.width).toBe(260);
    await expectHangsRight(fold, (await palette.boundingBox())!);
    await fold.click();
    await expect.poll(async () => (await palette.boundingBox())!.width).toBe(48);
    const expand = palette.getByTestId("palette-strip-expand");
    await expect(expand).toHaveAttribute("aria-expanded", "false");
    await expect(expand).toHaveAttribute("data-tip", "Show the full Components panel");
    await expectHangsRight(expand, (await palette.boundingBox())!);
    // It moves with the edge and turns round.
    await expect(expand.locator("svg")).toHaveAttribute("data-direction", "right");
    await expand.click();
    await expect(palette.getByTestId("palette-fold").locator("svg")).toHaveAttribute("data-direction", "left");
  });
});
