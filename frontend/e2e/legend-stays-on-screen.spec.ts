/**
 * The graph Legend opens where its button is, always stays on screen, and
 * can be dragged to a corner (#593).
 *
 * On Botvinick and on EGO:
 *  - opened from each corner (sent there with the arrow keys on its title),
 *    the panel lands in that corner, where the folded button was;
 *  - the graph area shrinks (the bottom panel dragged taller, the window made
 *    smaller, the Inspector panel docked right): the Legend stays wholly on
 *    screen at its corner, folds to its button only when the area is too
 *    small for it, and opens again when there is room;
 *  - dragged by its title to another corner, it snaps there, and after a
 *    reload and a resize it is still there and wholly visible;
 *  - nothing is under it (or any overlay) after a Fit (#533, #567).
 */
import { mutatingTest as test, expect, closePalette, fitGraph } from "./test-base";
import type { Locator, Page } from "@playwright/test";
import path from "path";
import { fileURLToPath } from "url";
import { nodesUnderOverlays } from "../src/utils/canvasFreeSpace";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REFERENCE = path.resolve(__dirname, "..", "..", "backend", "reference_models");
const MODELS = [
  { name: "Botvinick", file: path.join(REFERENCE, "Botvinick_conflict_monitoring_model.py") },
  { name: "EGO", file: path.join(REFERENCE, "Giallanza2024_ego_study2.py") },
];

/** The Legend's offset from its corner, by default (utils/legendAnchor.ts). */
const OFFSET = 12;

async function openModel(page: Page, file: string) {
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/model/load") && r.ok(), { timeout: 90_000 }),
    prompt.press("Enter"),
  ]);
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 90_000 });
}

const legendButton = (page: Page) => page.getByTestId("gsc-legend-show");
const legendPanel = (page: Page) => page.getByTestId("gsc-legend");

async function box(l: Locator) {
  const b = (await l.boundingBox())!;
  return { x0: b.x, y0: b.y, x1: b.x + b.width, y1: b.y + b.height };
}
const canvasBox = (page: Page) => box(page.getByTestId("graph-canvas-viewport"));

/** `l` lies wholly inside the graph area. */
async function expectOnScreen(page: Page, l: Locator, when: string) {
  const c = await canvasBox(page);
  const b = await box(l);
  expect(b.x0, `${when}: left edge inside`).toBeGreaterThanOrEqual(c.x0 - 1);
  expect(b.y0, `${when}: top edge inside`).toBeGreaterThanOrEqual(c.y0 - 1);
  expect(b.x1, `${when}: right edge inside`).toBeLessThanOrEqual(c.x1 + 1);
  expect(b.y1, `${when}: bottom edge inside`).toBeLessThanOrEqual(c.y1 + 1);
}

/**
 * `l` sits in `corner` of the graph area, at most `within` px from its two
 * sides. In the bottom-left it sits beside the zoom controls, never over them
 * (#55): `within` counts from their right edge there. Retried, since a panel
 * that changes size settles over a few frames.
 */
async function expectInCorner(page: Page, l: Locator, corner: string, when: string, within = OFFSET + 2) {
  await expect(l).toHaveAttribute("data-legend-corner", corner);
  await expect(async () => {
    const c = await canvasBox(page);
    const b = await box(l);
    let gx = corner.endsWith("l") ? b.x0 - c.x0 : c.x1 - b.x1;
    if (corner === "bl") {
      const controls = await box(page.locator(".react-flow__controls"));
      expect(b.x0, `${when}: clear of the zoom controls`).toBeGreaterThanOrEqual(controls.x1);
      gx = b.x0 - controls.x1;
    }
    const gy = corner.startsWith("t") ? b.y0 - c.y0 : c.y1 - b.y1;
    expect(gx, `${when}: from the ${corner} corner's side`).toBeGreaterThanOrEqual(-1);
    expect(gx, `${when}: from the ${corner} corner's side`).toBeLessThanOrEqual(within);
    expect(gy, `${when}: from the ${corner} corner's top or bottom`).toBeGreaterThanOrEqual(-1);
    expect(gy, `${when}: from the ${corner} corner's top or bottom`).toBeLessThanOrEqual(within);
  }).toPass({ timeout: 5000 });
}

/** Whichever is showing, the open Legend or its button. */
async function shownLegend(page: Page): Promise<Locator> {
  await expect(legendPanel(page).or(legendButton(page))).toBeVisible();
  return (await legendPanel(page).isVisible()) ? legendPanel(page) : legendButton(page);
}

/** After a Fit, no node lies under the Legend or any other overlay. */
async function expectNothingCovered(page: Page, when: string) {
  await fitGraph(page);
  const read = await page.evaluate(() => {
    const b = (r: DOMRect) => ({ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom });
    const canvas = document.querySelector('[data-testid="graph-canvas-viewport"]')!;
    return {
      nodes: [...document.querySelectorAll(".react-flow__node")].map((n) => ({ id: n.getAttribute("data-id") ?? "", ...b(n.getBoundingClientRect()) })),
      overlays: [...canvas.querySelectorAll(".react-flow__controls, [data-pnv-canvas-overlay]")]
        .map((o) => b(o.getBoundingClientRect()))
        .filter((o) => o.x1 > o.x0 && o.y1 > o.y0),
    };
  });
  expect(nodesUnderOverlays(read.nodes, read.overlays), `${when}: nodes under an overlay`).toEqual([]);
}

/** Drag the bottom panel's top edge by `dy` px (negative: a taller panel). */
async function dragPanelEdge(page: Page, dy: number) {
  const line = (await page.getByTestId("bottom-panel-handle").boundingBox())!;
  const x = line.x + line.width * 0.25;
  const y = line.y + line.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + dy / 2, { steps: 4 });
  await page.mouse.move(x, y + dy, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(300);
}

async function start(page: Page, file: string, opts: { bottom?: boolean } = {}) {
  await page.addInitScript((bottom) => {
    // Only on the first load: a reload keeps what the test did.
    if (sessionStorage.getItem("legend593-started")) return;
    sessionStorage.setItem("legend593-started", "1");
    localStorage.setItem("psyneuview_layout_code_visible", "false");
    localStorage.setItem("psyneuview_layout_bottom_visible", String(bottom));
  }, !!opts.bottom);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await closePalette(page);
  await openModel(page, file);
  // Folded by default (#7), in the default corner.
  await expect(legendButton(page)).toBeVisible({ timeout: 30_000 });
  await expectInCorner(page, legendButton(page), "tl", "the button at first");
}

for (const model of MODELS) {
  test.describe(`the Legend stays where it belongs, ${model.name} (#593)`, { tag: "@ci" }, () => {
    test("opens from each corner where its button is", async ({ page }) => {
      test.setTimeout(180_000);
      await start(page, model.file);
      // Each corner in turn, sent there from the keyboard (#411).
      for (const [key, corner] of [["", "tl"], ["ArrowRight", "tr"], ["ArrowDown", "br"], ["ArrowLeft", "bl"]] as const) {
        if (key) {
          await legendButton(page).click();
          await page.getByTestId("gsc-legend-handle").press(key);
          await page.getByTestId("gsc-legend-hide").click();
        }
        const button = await box(legendButton(page));
        await expectInCorner(page, legendButton(page), corner, `the button in ${corner}`);
        await legendButton(page).click();
        await expect(legendPanel(page)).toBeVisible();
        await expectInCorner(page, legendPanel(page), corner, `the panel opened from ${corner}`);
        // It grows away from the corner: the corner's two sides line up with the button's.
        const panel = await box(legendPanel(page));
        const sx = corner.endsWith("l") ? panel.x0 - button.x0 : panel.x1 - button.x1;
        const sy = corner.startsWith("t") ? panel.y0 - button.y0 : panel.y1 - button.y1;
        expect(Math.abs(sx), `${corner}: the panel's side is the button's`).toBeLessThanOrEqual(1);
        expect(Math.abs(sy), `${corner}: the panel's top or bottom is the button's`).toBeLessThanOrEqual(1);
        await expectOnScreen(page, legendPanel(page), `open in ${corner}`);
        if (corner !== "bl") await page.getByTestId("gsc-legend-hide").click();
      }
      await expectNothingCovered(page, "open in the bottom-left");
    });

    test("stays wholly on screen as the graph area shrinks, folding only when it can't fit", async ({ page }) => {
      test.setTimeout(240_000);
      await start(page, model.file, { bottom: true });
      await legendButton(page).click();
      // In the bottom-right: the corner a taller bottom panel pushes on.
      await page.getByTestId("gsc-legend-handle").press("ArrowRight");
      await page.getByTestId("gsc-legend-handle").press("ArrowDown");
      await expectInCorner(page, legendPanel(page), "br", "bottom-right");

      // The bottom panel dragged taller.
      await dragPanelEdge(page, -150);
      await expectOnScreen(page, await shownLegend(page), "a taller bottom panel");
      await expectInCorner(page, legendPanel(page), "br", "a taller bottom panel");

      // The window made smaller.
      await page.setViewportSize({ width: 1000, height: 700 });
      await page.waitForTimeout(300);
      await expectOnScreen(page, await shownLegend(page), "a smaller window");

      // The Inspector panel docked right.
      await page.getByTestId("bottom-panel-dock").click();
      await expect(page.getByTestId("bottom-panel-dock")).toHaveAttribute("data-dock", "right");
      await page.waitForTimeout(300);
      await expectOnScreen(page, await shownLegend(page), "docked right");
      await expectNothingCovered(page, "docked right");

      // Too small for it: folded to its button, still on screen in its corner.
      // The window made short enough that the graph area is lower than the Legend.
      const panelHeight = (await box(legendPanel(page))).y1 - (await box(legendPanel(page))).y0;
      const areaHeight = (await canvasBox(page)).y1 - (await canvasBox(page)).y0;
      await page.setViewportSize({ width: 1000, height: Math.round(700 - (areaHeight - panelHeight) - 30) });
      await expect(legendButton(page)).toHaveAttribute("data-legend-folded-for-space", "true");
      await expect(legendPanel(page)).toHaveCount(0);
      await expectOnScreen(page, legendButton(page), "folded for space");
      await expectInCorner(page, legendButton(page), "br", "folded for space");

      // Room again: open again, where it was.
      await page.setViewportSize({ width: 1440, height: 900 });
      await expect(legendPanel(page)).toBeVisible();
      await expectInCorner(page, legendPanel(page), "br", "room again");
      await expectOnScreen(page, legendPanel(page), "room again");
    });

    test("drags to another corner, and stays there over a reload and a resize", async ({ page }) => {
      test.setTimeout(240_000);
      await start(page, model.file);
      await legendButton(page).click();
      await expectInCorner(page, legendPanel(page), "tl", "before the drag");

      // Drag it by its title towards the bottom-right, and drop.
      const handle = (await page.getByTestId("gsc-legend-handle").boundingBox())!;
      const c = await canvasBox(page);
      const x = handle.x + 10;
      const y = handle.y + handle.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 2, y + 1); // under the threshold: not a drag yet
      await expect(legendPanel(page)).not.toHaveClass(/pnv-legend-dragging/);
      await page.mouse.move((c.x0 + c.x1) * 0.6, (c.y0 + c.y1) * 0.6, { steps: 6 });
      await page.mouse.move(c.x1 - 150, c.y1 - 120, { steps: 6 });
      await page.mouse.up();
      await expect(legendPanel(page)).toHaveAttribute("data-legend-corner", "br");
      await expectOnScreen(page, legendPanel(page), "dropped");
      const dropped = await box(legendPanel(page));
      const offset = { x: c.x1 - dropped.x1, y: c.y1 - dropped.y1 };
      await expectNothingCovered(page, "dropped in the bottom-right");

      // A reload: the button and the panel are in the bottom-right, at the same offset.
      await page.reload();
      await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 90_000 }).catch(async () => {
        await openModel(page, model.file);
      });
      await expect(legendButton(page)).toBeVisible({ timeout: 30_000 });
      await expectInCorner(page, legendButton(page), "br", "the button after a reload", Math.max(offset.x, offset.y) + 2);
      await legendButton(page).click();
      const again = await box(legendPanel(page));
      const c2 = await canvasBox(page);
      expect(Math.abs(c2.x1 - again.x1 - offset.x), "the same offset from the right").toBeLessThanOrEqual(2);
      expect(Math.abs(c2.y1 - again.y1 - offset.y), "the same offset from the bottom").toBeLessThanOrEqual(2);

      // A resize: still in the bottom-right, wholly visible.
      await page.setViewportSize({ width: 1100, height: 720 });
      await page.waitForTimeout(300);
      await expect(legendPanel(page)).toHaveAttribute("data-legend-corner", "br");
      await expectOnScreen(page, legendPanel(page), "after a resize");
      const resized = await box(legendPanel(page));
      const c3 = await canvasBox(page);
      expect(Math.abs(c3.x1 - resized.x1 - offset.x), "the offset kept after a resize").toBeLessThanOrEqual(2);
      expect(Math.abs(c3.y1 - resized.y1 - offset.y), "the offset kept after a resize").toBeLessThanOrEqual(2);

      // View ▸ Panels ▸ Reset panels: back to the top-left.
      await page.getByTestId("layout-menu-button").click();
      await page.getByTestId("view-menu-panels").click(); // View ▸ Panels (#607)
      await page.getByTestId("layout-menu-reset-panels").click();
      await expectInCorner(page, await shownLegend(page), "tl", "after Reset panels");
    });
  });
}

/** Settings ▸ Appearance ▸ Canvas controls ▸ Legend starts in. */
async function chooseStartCorner(page: Page, corner: string) {
  await page.getByTestId("settings-button").click();
  await expect(page.getByTestId("settings-panel")).toBeVisible();
  await page.getByTestId("settings-section-appearance").click();
  const setting = page.getByTestId("setting-graph-legend-start-corner");
  await setting.scrollIntoViewIfNeeded();
  await setting.selectOption(corner);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-panel")).toBeHidden();
}

test.describe("the corner the Legend starts in is a setting (#593)", { tag: "@ci" }, () => {
  test("a dragged Legend keeps its place over a setting change; Reset puts it in the chosen corner", async ({ page }) => {
    test.setTimeout(180_000);
    await start(page, MODELS[0].file);
    await legendButton(page).click();

    // Dragged to the bottom-right.
    const handle = (await page.getByTestId("gsc-legend-handle").boundingBox())!;
    const c = await canvasBox(page);
    await page.mouse.move(handle.x + 10, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(c.x1 - 150, c.y1 - 120, { steps: 8 });
    await page.mouse.up();
    await expectInCorner(page, legendPanel(page), "br", "dragged", 200);

    // The setting changes: the dragged Legend stays where it was put.
    await chooseStartCorner(page, "tr");
    await expectInCorner(page, legendPanel(page), "br", "after the setting changed", 200);

    // Reset panels: in the chosen corner, wholly on screen, and the notice says so.
    await page.getByTestId("layout-menu-button").click();
    await page.getByTestId("view-menu-panels").click(); // View ▸ Panels (#607)
    await page.getByTestId("layout-menu-reset-panels").click();
    await expect(page.getByTestId("notification-message").filter({ hasText: "Panels reset" })).toContainText(
      "the Legend in the top-right corner",
    );
    const shown = await shownLegend(page);
    await expectInCorner(page, shown, "tr", "after Reset panels");
    await expectOnScreen(page, shown, "after Reset panels");

    // Not moved by hand now: a setting change moves it there at once.
    await chooseStartCorner(page, "bl");
    await expectInCorner(page, await shownLegend(page), "bl", "after choosing Bottom left");
    await expectOnScreen(page, await shownLegend(page), "after choosing Bottom left");
  });
});
