/**
 * Panel-edge tabs are centred on their edge (#530) and sit on the divider
 * between two panes (#980).
 *
 * Where two panes meet at a drag bar (the code editor | the graph, the graph
 * / the bottom panel), the owner wants the tab ON the bar, half on each side,
 * so it reads as part of the divider. A collapsed pane leaves a gutter at the
 * window's edge, which is then the divider: the tab is centred on its line,
 * inside the gutter. The Components panel, a narrow rail inside the graph's
 * pane, keeps #530's tab hanging off its edge. This reads where the browser
 * draws each tab, open and collapsed: its centre on the divider's line
 * within 1px, centred along the edge within 2px, and on top where it is
 * drawn (not hidden under the canvas). The code editor's tab is level with
 * the bar above the bottom panel, and moves with it; with no bar on that
 * side, or with Settings ▸ Appearance ▸ Code editor handle at "Middle of the
 * window", it is in the middle (#933, #982).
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

/** Where the handle's divider line is drawn: its 1px line's centre, across the edge. */
async function lineAt(page: Page, handleTestId: string, vertical: boolean): Promise<number> {
  return page.evaluate(
    ({ id, vertical }) => {
      const line = document.querySelector(`[data-testid="${id}"] .pnv-handle__line`)!;
      const r = line.getBoundingClientRect();
      const cs = getComputedStyle(line, "::before");
      // The ::before is the drawn line: its offset and thickness in the band.
      const off = parseFloat(vertical ? cs.left : cs.top) + parseFloat(vertical ? cs.marginLeft : cs.marginTop);
      const thick = parseFloat(vertical ? cs.width : cs.height);
      return (vertical ? r.x : r.y) + off + thick / 2;
    },
    { id: handleTestId, vertical },
  );
}

/** A screenshot of the window around the tab, for the issue's Picture log (#980). */
async function picture(page: Page, name: string, tab: Locator) {
  const t = (await tab.boundingBox())!;
  const vp = page.viewportSize()!;
  const x = Math.max(0, t.x + t.width / 2 - 120);
  const y = Math.max(0, t.y + t.height / 2 - 90);
  const clip = { x, y, width: Math.min(240, vp.width - x), height: Math.min(180, vp.height - y) };
  await test.info().attach(name, { body: await page.screenshot({ clip }), contentType: "image/png" });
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
 * A tab on a vertical divider at `lineX`, centred top to bottom on `along`
 * (the part of the edge it is centred on): its centre on the line (±1px).
 */
async function expectOnVerticalDivider(tab: Locator, lineX: number, along: Box) {
  const t = (await tab.boundingBox())!;
  expect(Math.abs(t.x + t.width / 2 - lineX), "the tab's centre is on the divider").toBeLessThanOrEqual(1);
  expect(Math.abs(t.y + t.height / 2 - (along.y + along.height / 2)), "centred top to bottom on the edge").toBeLessThanOrEqual(2);
  await expectOnTop(tab);
}

/** A tab on a horizontal divider at `lineY`, centred left to right on `along`. */
async function expectOnHorizontalDivider(tab: Locator, lineY: number, along: Box) {
  const t = (await tab.boundingBox())!;
  expect(Math.abs(t.y + t.height / 2 - lineY), "the tab's centre is on the divider").toBeLessThanOrEqual(1);
  expect(Math.abs(t.x + t.width / 2 - (along.x + along.width / 2)), "centred left to right on the edge").toBeLessThanOrEqual(2);
  await expectOnTop(tab);
}

/**
 * A tab on a vertical edge, hanging off to the right of a panel whose box is
 * `panel` (#530): centred top to bottom on the panel, and outside it. The
 * Components panel's tab overlaps the panel's own 1px border, where its line
 * is drawn, so one pixel is allowed.
 */
async function expectHangsRight(tab: Locator, panel: Box) {
  const t = (await tab.boundingBox())!;
  expect(Math.abs(t.y + t.height / 2 - (panel.y + panel.height / 2)), "centred top to bottom on the edge").toBeLessThanOrEqual(2);
  expect(t.x, "outside the panel, on its right").toBeGreaterThanOrEqual(panel.x + panel.width - 1);
  expect(t.x, "attached to the edge").toBeLessThanOrEqual(panel.x + panel.width + 1);
  await expectOnTop(tab);
}

test.describe("panel-edge tabs: on the divider between two panes (#980), centred along it (#530)", { tag: "@ci" }, () => {
  test("the code editor and the bottom panel on their dividers, the Components panel hanging, open and collapsed", async ({ page }) => {
    await openStroop(page);

    // The code editor: on the divider at its right edge, level with the bar
    // above the bottom panel (#982).
    const code = page.getByTestId("code-pane-toggle");
    await expect(code).toHaveAttribute("aria-expanded", "true");
    const graphPart = async (pane: Box): Promise<Box> => {
      const bar = await lineAt(page, "bottom-panel-handle", false);
      return { ...pane, y: bar, height: 0 };
    };
    await expect(page.getByTestId("code-pane-handle")).toHaveAttribute("data-tab-side", "center");
    const codePane = await rect(page, "#pnv-pane-code");
    const codeLine = await lineAt(page, "code-pane-handle", true);
    expect(Math.abs(codeLine - (codePane.x + codePane.width)), "the line is the divider").toBeLessThanOrEqual(1);
    await expectOnVerticalDivider(code, codeLine, await graphPart(codePane));
    await picture(page, "code-editor-open", code);
    await code.click();
    await expect(code).toHaveAttribute("aria-expanded", "false");
    // Collapsed, a gutter at the window's left is the divider: the tab sits on
    // its line, wholly inside it, off the Components panel beside it.
    const codeGutter = (await page.getByTestId("split-outer-gutter").boundingBox())!;
    const codeLineCollapsed = await lineAt(page, "code-pane-handle", true);
    expect(Math.abs(codeLineCollapsed - (codeGutter.x + codeGutter.width / 2)), "the line runs down the gutter").toBeLessThanOrEqual(1);
    await expectOnVerticalDivider(code, codeLineCollapsed, await graphPart(await rect(page, "#pnv-pane-code")));
    const c = (await code.boundingBox())!;
    expect(c.x).toBeGreaterThanOrEqual(codeGutter.x - 0.5);
    expect(c.x + c.width).toBeLessThanOrEqual(codeGutter.x + codeGutter.width + 0.5);
    await picture(page, "code-editor-collapsed", code);
    await code.click();
    await expect(code).toHaveAttribute("aria-expanded", "true");

    // The bottom panel: on the divider at its top edge, centred left to right.
    const bottom = page.getByTestId("bottom-panel-collapse");
    await expect(bottom).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("bottom-panel-handle")).toHaveAttribute("data-tab-side", "center");
    const bottomPane = await rect(page, "#pnv-pane-bottom");
    const bottomLine = await lineAt(page, "bottom-panel-handle", false);
    expect(Math.abs(bottomLine - bottomPane.y), "the line is the divider").toBeLessThanOrEqual(1);
    await expectOnHorizontalDivider(bottom, bottomLine, bottomPane);
    await picture(page, "bottom-panel-open", bottom);
    await bottom.click();
    await expect(bottom).toHaveAttribute("aria-expanded", "false");
    // Collapsed, the gutter at the window's foot is the divider, below the canvas.
    const gutter = (await page.getByTestId("split-inner-gutter").boundingBox())!;
    const bottomLineCollapsed = await lineAt(page, "bottom-panel-handle", false);
    expect(Math.abs(bottomLineCollapsed - (gutter.y + gutter.height / 2)), "the line runs along the gutter").toBeLessThanOrEqual(1);
    await expectOnHorizontalDivider(bottom, bottomLineCollapsed, gutter);
    const b = (await bottom.boundingBox())!;
    expect(b.y).toBeGreaterThanOrEqual(gutter.y - 0.5);
    expect(b.y + b.height).toBeLessThanOrEqual(gutter.y + gutter.height + 0.5);
    await picture(page, "bottom-panel-collapsed", bottom);
    await bottom.click();
    await expect(bottom).toHaveAttribute("aria-expanded", "true");

    // The Components panel: off its right edge, open in full and as the strip.
    const palette = page.getByTestId("palette-sidebar");
    const fold = palette.getByTestId("palette-fold");
    await expect(fold).toHaveAttribute("aria-expanded", "true");
    await expect.poll(async () => (await palette.boundingBox())!.width).toBe(260);
    await expect(page.getByTestId("palette-handle")).toHaveAttribute("data-tab-side", "after");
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

/** Drag the bar above the bottom panel so its line sits at `y` on screen. */
async function moveBarTo(page: Page, y: number) {
  const line = (await page.getByTestId("bottom-panel-handle").getByRole("separator").boundingBox())!;
  const [x, y0] = [line.x + line.width / 3, line.y + line.height / 2];
  await page.mouse.move(x, y0);
  await page.mouse.down();
  for (let i = 1; i <= 5; i++) await page.mouse.move(x, y0 + ((y - y0) * i) / 5);
  await page.mouse.up();
}

/** The code editor's ‹: its centre, top to bottom. */
async function codeTabCentre(page: Page): Promise<number> {
  const t = (await page.getByTestId("code-pane-toggle").boundingBox())!;
  return t.y + t.height / 2;
}

/** The middle of the code editor's divider, the full height of the work area. */
async function windowMiddle(page: Page): Promise<number> {
  const outer = await rect(page, '[data-testid="split-outer"]');
  return outer.y + outer.height / 2;
}

test.describe("the code editor's ‹ at the divider (#982)", { tag: "@ci" }, () => {
  test("default: level with the bar above the bottom panel, following it as it's dragged", async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await openStroop(page);
    const code = page.getByTestId("code-pane-toggle");
    const outer = await rect(page, '[data-testid="split-outer"]');
    for (const [f, name] of [[0.7, "code-handle-at-divider-low"], [0.4, "code-handle-at-divider-high"]] as const) {
      await moveBarTo(page, outer.y + outer.height * f);
      await expect
        .poll(async () => Math.abs((await codeTabCentre(page)) - (await lineAt(page, "bottom-panel-handle", false))), {
          message: `level with the bar at ${f}`,
        })
        .toBeLessThanOrEqual(1);
      // The bar really moved there, and the ‹ is on top of it, taking the click.
      expect(Math.abs((await lineAt(page, "bottom-panel-handle", false)) - (outer.y + outer.height * f))).toBeLessThanOrEqual(3);
      await expectOnTop(code);
      await picture(page, name, code);
    }
    await code.click();
    await expect(code).toHaveAttribute("aria-expanded", "false");
    await code.click();
    await expect(code).toHaveAttribute("aria-expanded", "true");
  });

  test("no bar on that side: in the middle, with the bottom panel hidden", async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await openStroop(page);
    const bottom = page.getByTestId("bottom-panel-collapse");
    await bottom.click();
    await expect(bottom).toHaveAttribute("aria-expanded", "false");
    await expect.poll(async () => Math.abs((await codeTabCentre(page)) - (await windowMiddle(page)))).toBeLessThanOrEqual(1);
  });

  test("no bar on that side: in the middle, with the bottom panel docked on the right", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("psyneuview.layout.bottomDock", "right"));
    await page.setViewportSize({ width: 1400, height: 900 });
    await openStroop(page);
    await expect(page.getByTestId("bottom-panel-collapse")).toHaveAttribute("aria-expanded", "true");
    await expect.poll(async () => Math.abs((await codeTabCentre(page)) - (await windowMiddle(page)))).toBeLessThanOrEqual(1);
  });

  test("Middle of the window: in the middle wherever the bar is; the setting offers both", async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await openStroop(page);
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-section-appearance").click();
    const select = page.getByTestId("setting-code-handle-place");
    await expect(select).toHaveValue("divider");
    await expect(select.locator("option")).toHaveText(["At the divider (default)", "Middle of the window"]);
    await select.scrollIntoViewIfNeeded();
    const row = (await select.locator("xpath=..").boundingBox())!;
    await test.info().attach("code-handle-setting", {
      body: await page.screenshot({ clip: { x: row.x - 8, y: row.y - 8, width: row.width + 16, height: row.height + 16 } }),
      contentType: "image/png",
    });
    await select.selectOption("window");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-panel")).toBeHidden();
    const outer = await rect(page, '[data-testid="split-outer"]');
    for (const f of [0.7, 0.45]) {
      await moveBarTo(page, outer.y + outer.height * f);
      await expect.poll(async () => Math.abs((await codeTabCentre(page)) - (await windowMiddle(page)))).toBeLessThanOrEqual(1);
    }
    await picture(page, "code-handle-middle-of-window", page.getByTestId("code-pane-toggle"));
  });
});
