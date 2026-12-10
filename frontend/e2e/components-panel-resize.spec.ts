/**
 * Components panel: the open panel is resizable by dragging its edge (#718).
 *
 * - The line on the open panel's border with the graph is a 24px band with
 *   the column-resize pointer and a grip that shows on hover and focus. The
 *   band lies over the panel, reaching at most 6 px into the graph, and the
 *   panel's own controls under it (the search box, a row's star) keep their
 *   clicks.
 * - Dragged, the width follows the pointer, within 220 px and the smaller of
 *   480 px and 40% of the window; it is remembered across a reload.
 * - Double-click the line, or Home on it, for the default 260 px. ←/→ change
 *   it by 16 px, with Shift by 64.
 * - Settings ▸ Appearance ▸ Panels ▸ Reset panel layout forgets it too.
 * - The graph is not re-fitted (its zoom stays), the strip keeps its own
 *   width and has no resize line, and long names re-flow at the new width.
 */
import { readOnlyTest as test, expect } from "./test-base";
import { readFileSync, writeFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fixturePath } from "./fixtures";

type Page = import("@playwright/test").Page;

async function open(page: Page, width = 1440) {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(() => {
    // The panel starts open, and only the first load starts it so: a reload
    // keeps whatever the test did.
    if (!sessionStorage.getItem("pnv-718-started")) {
      sessionStorage.setItem("pnv-718-started", "1");
      localStorage.setItem("psyneuview.components.start", "open");
    }
  });
  await page.goto("/");
  await loadModel(page);
}

/** Open a copy of the two-mechanism model from its path. */
async function loadModel(page: Page) {
  const dir = mkdtempSync(path.join(tmpdir(), "panel-resize-"));
  const file = path.join(dir, "two_mech_projection.py");
  writeFileSync(file, readFileSync(fixturePath("two_mech_projection"), "utf8"));
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await prompt.press("Enter");
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("palette-fold")).toBeVisible();
}

const sidebar = (page: Page) => page.getByTestId("palette-sidebar");
const edge = (page: Page) => sidebar(page).getByRole("separator", { name: "Components panel width" });
const panelWidth = async (page: Page) => Math.round((await sidebar(page).boundingBox())!.width);
const remembered = (page: Page) => page.evaluate(() => localStorage.getItem("psyneuview.components.panelWidth"));
const zoom = (page: Page) =>
  page.locator(".react-flow__viewport").evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).a);

/** Drag the edge by dx, from a point on the line above the fold tab. */
async function dragEdge(page: Page, dx: number) {
  const b = (await edge(page).boundingBox())!;
  const x = b.x + b.width / 2;
  const y = b.y + 120;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y, { steps: 4 });
  await page.mouse.move(x + dx, y, { steps: 4 });
  await page.mouse.up();
}

test.describe("Components panel: resizable open panel (#718)", { tag: "@ci" }, () => {
  test("the resize band lies over the panel: a click 6 px into the graph reaches the graph; folded, no band", async ({ page }) => {
    await open(page);
    const panel = (await sidebar(page).boundingBox())!;
    const band = (await edge(page).boundingBox())!;
    expect(band.width, "a hit area of 24 px or more").toBeGreaterThanOrEqual(24);
    // Centred on the border it reached 11 px into the graph, and clicks near
    // the graph's left edge (selecting, placing, panning) grabbed the resize.
    expect(band.x + band.width - (panel.x + panel.width), "how far the band reaches into the graph").toBeLessThanOrEqual(6);
    const y = band.y + 120;
    const hit = (x: number) =>
      page.evaluate(([x, y]) => {
        const el = document.elementFromPoint(x, y);
        return el?.closest(".react-flow__pane") ? "graph" : el?.closest('[role="separator"]') ? "band" : el?.tagName ?? "nothing";
      }, [x, y] as const);
    expect(await hit(panel.x + panel.width + 6)).toBe("graph");
    expect(await hit(panel.x + panel.width - 10)).toBe("band");
    // The panel's own controls under the band keep their clicks: the search
    // box to its right end.
    const searchBox = (await page.getByRole("textbox", { name: "Search components" }).boundingBox())!;
    const atSearchEnd = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x, y)?.getAttribute("aria-label") ?? "",
      [searchBox.x + searchBox.width - 2, searchBox.y + searchBox.height / 2] as const,
    );
    expect(atSearchEnd).toBe("Search components");
    // ...and a row's trailing favourite star keeps its 24 px hit area across,
    // swept point by point with the band present (#627).
    await page.getByRole("textbox", { name: "Search components" }).fill("TransferMechanism");
    const star = sidebar(page).getByTestId("palette-fav-star").first();
    await star.locator("xpath=ancestor::*[contains(@class,'pnv-palette-row')][1]").hover();
    const starHit = await star.evaluate((node) => {
      const r = node.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const on = (x: number) => {
        const h = document.elementFromPoint(x, cy);
        return !!h && (h === node || node.contains(h));
      };
      let left = 0, right = 0;
      while (left < 40 && on(cx - left - 1)) left++;
      while (right < 40 && on(cx + right + 1)) right++;
      return { width: left + right + 1, starRightFromPanelEdge: (node.closest('[data-testid="palette-sidebar"]') as HTMLElement).getBoundingClientRect().right - r.right };
    });
    expect(starHit.width, `star hit width beside the band: ${JSON.stringify(starHit)}`).toBeGreaterThanOrEqual(24);
    await page.getByRole("textbox", { name: "Search components" }).fill("");
    // Folded to the strip there is nothing to resize: no band, only the tab.
    await page.getByTestId("palette-fold").click();
    await expect(page.getByTestId("palette-strip-expand")).toBeVisible();
    await expect(edge(page)).toHaveCount(0);
    const strip = (await sidebar(page).boundingBox())!;
    expect(await hit(strip.x + strip.width + 3)).toBe("graph");
  });

  test("drag to 360, reload: still 360; double-click: back to 260; the graph keeps its zoom", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page);
    expect(await panelWidth(page)).toBe(260);
    const band = (await edge(page).boundingBox())!;
    expect(band.width, "a hit area of 24 px or more").toBeGreaterThanOrEqual(24);
    expect(await edge(page).evaluate((e) => getComputedStyle(e).cursor)).toBe("col-resize");
    const z = await zoom(page);

    await dragEdge(page, 100);
    await expect.poll(() => panelWidth(page)).toBe(360);
    await expect(edge(page)).toHaveAttribute("aria-valuetext", "360 pixels");
    expect(await remembered(page)).toBe("360");
    // The graph beside it gave up the room, and was not re-fitted.
    const pane = (await page.locator(".react-flow__pane").boundingBox())!;
    const box = (await sidebar(page).boundingBox())!;
    expect(Math.abs(pane.x - (box.x + box.width))).toBeLessThan(2);
    await page.waitForTimeout(400);
    expect(await zoom(page)).toBeCloseTo(z, 5);

    await page.reload();
    await loadModel(page);
    await expect.poll(() => panelWidth(page)).toBe(360);

    await edge(page).dblclick({ position: { x: 12, y: 120 } });
    await expect.poll(() => panelWidth(page)).toBe(260);
    expect(await remembered(page)).toBeNull();
  });

  test("the limits hold: 220 at the least, 480 or 40% of the window at the most", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page);
    await dragEdge(page, -200);
    await expect.poll(() => panelWidth(page)).toBe(220);
    await dragEdge(page, 600);
    await expect.poll(() => panelWidth(page)).toBe(480);
    await expect(edge(page)).toHaveAttribute("aria-valuemax", "480");
    // A narrower window holds it at 40% (400 of 1000) without forgetting 480.
    await page.setViewportSize({ width: 1000, height: 900 });
    await expect.poll(() => panelWidth(page)).toBe(400);
    await expect(edge(page)).toHaveAttribute("aria-valuemax", "400");
    expect(await remembered(page)).toBe("480");
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(() => panelWidth(page)).toBe(480);
  });

  test("the keyboard: ←/→ by 16, Shift by 64, Home resets; a grip on focus and hover", async ({ page }) => {
    await open(page);
    const grip = () => edge(page).evaluate((e) => getComputedStyle(e, "::after").opacity);
    expect(await grip()).toBe("0");
    await edge(page).focus();
    await expect(edge(page)).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => panelWidth(page)).toBe(276);
    expect(await grip(), "the grip shows on keyboard focus").toBe("1");
    await page.keyboard.press("Shift+ArrowRight");
    await expect.poll(() => panelWidth(page)).toBe(340);
    await page.keyboard.press("ArrowLeft");
    await expect.poll(() => panelWidth(page)).toBe(324);
    await expect(edge(page)).toHaveAttribute("aria-valuenow", "324");
    expect(await remembered(page)).toBe("324");
    await page.keyboard.press("Home");
    await expect.poll(() => panelWidth(page)).toBe(260);
    // Enter still folds the panel, as on every edge.
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("palette-strip-expand")).toBeVisible();
    await page.getByTestId("palette-strip-expand").click();
    // Wait out the 0.15 s opening: measured mid-way, the band is still moving
    // and the pointer ends up beside it, not on it.
    await expect.poll(() => panelWidth(page)).toBe(260);
    const b = (await edge(page).boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + 120);
    await expect.poll(grip, { message: "the grip shows on hover" }).toBe("1");
  });

  test("Reset panel layout forgets the width; the strip keeps its own width with no resize line", async ({ page }) => {
    await open(page);
    await dragEdge(page, 140);
    await expect.poll(() => panelWidth(page)).toBe(400);
    // Folded, the strip is as narrow as ever, and only the tab acts.
    await page.getByTestId("palette-fold").click();
    await expect.poll(() => panelWidth(page)).toBeLessThan(80);
    await expect(edge(page)).toHaveCount(0);
    await page.getByTestId("palette-strip-expand").click();
    await expect.poll(() => panelWidth(page)).toBe(400);

    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-section-appearance").click();
    await page.getByTestId("setting-reset-panel-layout").click();
    await page.keyboard.press("Escape");
    expect(await remembered(page)).toBeNull();
    // The panel starts open here (its starting setting), at the default width.
    if (await page.getByTestId("palette-strip-expand").isVisible()) await page.getByTestId("palette-strip-expand").click();
    await expect.poll(() => panelWidth(page)).toBe(260);
  });

  test("long names re-flow: cut short at 220, whole at 480", async ({ page }) => {
    await open(page);
    await page.getByPlaceholder("Search components…").fill("RecurrentTransferMechanism");
    const label = sidebar(page)
      .locator('[data-testid="palette-item"][data-type="RecurrentTransferMechanism"]')
      .first()
      .getByTestId("palette-item-pick")
      .locator("span")
      .first();
    await expect(label).toBeVisible();
    const cut = () => label.evaluate((e) => e.scrollWidth > e.clientWidth);
    await dragEdge(page, -100);
    await expect.poll(() => panelWidth(page)).toBe(220);
    expect(await cut(), "cut short at 220").toBe(true);
    await dragEdge(page, 400);
    await expect.poll(() => panelWidth(page)).toBe(480);
    await expect.poll(cut, { message: "whole at 480" }).toBe(false);
  });
});
