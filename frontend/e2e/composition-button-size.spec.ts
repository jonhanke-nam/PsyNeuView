/**
 * The buttons on a composition are larger by default, with a size setting
 * (#594): Settings ▸ Appearance ▸ Canvas controls ▸ Composition button size.
 *
 * On EGO, the model they were too small on:
 *  - by default (Medium) a frame's buttons are at least 24 x 24 px at 100%
 *    zoom, larger than the old 28 x 26 px, with a larger symbol;
 *  - Settings search finds the setting; choosing Large makes them larger at
 *    once, and Small gives the old size back, while the EM frame keeps its
 *    size and place whatever the size;
 *  - the choice is remembered over a reload;
 *  - Collapse and Expand still work, and Expand follows the setting too;
 *  - zoomed out (EGO fitted, about 0.2 to 0.37), they stop shrinking at 20 px
 *    on screen at every size, and fold and unfold still work there;
 *  - nothing hidden (design principle 3): at every size no button covers a
 *    node, a line's end or a name, the frame open (fitted) and collapsed
 *    (fitted, and zoomed out).
 */
import { mutatingTest as test, expect, closePalette } from "./test-base";
import type { Locator, Page } from "@playwright/test";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EGO = path.resolve(__dirname, "..", "..", "backend", "reference_models", "Giallanza2024_ego_study2.py");
const SIZE_KEY = "psyneuview.graph.compositionButtonSize";
const OLD = { width: 28, height: 26, glyph: 15 };

const loaded = (page: Page) =>
  page.waitForResponse((r) => r.url().includes("/api/model/load"), { timeout: 60_000 });

async function openEgo(page: Page) {
  await page.goto("/");
  await closePalette(page);
  await page.getByRole("button", { name: /Open/ }).first().click();
  await page.getByRole("button", { name: "Open from path…" }).click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(EGO);
  await Promise.all([loaded(page), prompt.press("Enter")]);
  await expect(canvas(page).locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
}

const canvas = (page: Page) => page.getByTestId("graph-canvas");
const button = (page: Page, name: RegExp) => canvas(page).getByRole("button", { name }).first();
const frame = (page: Page) =>
  canvas(page).locator('.react-flow__node-compositionNode[data-id="EM"], .react-flow__node-compositionNode[data-id="cluster::EM"]');
const zoom = (page: Page) =>
  page.locator(".react-flow__viewport").evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).a);

/**
 * A button's size at 100% zoom (its laid-out size, before the canvas's zoom and
 * any zoomed-out enlargement), and its symbol's, whatever the zoom is now.
 */
async function sizeAt100(page: Page, b: Locator) {
  return b.evaluate((el) => ({
    width: (el as HTMLElement).offsetWidth,
    height: (el as HTMLElement).offsetHeight,
    glyph: parseFloat(getComputedStyle(el).fontSize),
  }));
}

/** A button's size on screen now. */
async function onScreen(b: Locator) {
  const box = (await b.boundingBox())!;
  return { width: box.width, height: box.height };
}

/** Zoomed out, a button stops shrinking at 20 px on screen (#594). */
const MIN_ON_SCREEN = 20;
async function expectAtLeastMinOnScreen(b: Locator) {
  const s = await onScreen(b);
  expect(s.height).toBeGreaterThanOrEqual(MIN_ON_SCREEN - 0.1);
  expect(s.width).toBeGreaterThanOrEqual(MIN_ON_SCREEN - 0.1);
}

async function actualSize(page: Page) {
  await page.keyboard.press("ControlOrMeta+0");
  await expect.poll(() => zoom(page)).toBe(1);
}

/** Fit (⌘9), and let the view settle: a model may open fitted already. */
async function fit(page: Page) {
  await page.keyboard.press("ControlOrMeta+9");
  await page.waitForTimeout(400);
}

/** The EM frame's box in flow units, which no button size may change. */
async function frameBox(page: Page) {
  const z = await zoom(page);
  const b = (await frame(page).boundingBox())!;
  return { width: Math.round(b.width / z), height: Math.round(b.height / z) };
}

/** What a composition button covers: nodes, and the ends of lines. Empty is right. */
function covered(page: Page) {
  return page.evaluate(() => {
    const root = document.querySelector('[data-testid="graph-canvas"]')!;
    const buttons = [...root.querySelectorAll("button")].filter((b) =>
      /^(Enter|Inset|Collapse|Expand) composition /.test(b.getAttribute("aria-label") ?? ""),
    );
    const over = (r: DOMRect, s: DOMRect) => r.left < s.right && r.right > s.left && r.top < s.bottom && r.bottom > s.top;
    const found: string[] = [];
    const vp = root.querySelector(".react-flow__viewport")!;
    const zoom = new DOMMatrixReadOnly(getComputedStyle(vp).transform).a;
    const nodes = [...root.querySelectorAll(".react-flow__node:not(.react-flow__node-compositionNode)")];
    // Names: a node's, and an open frame's in its header.
    const names = [...root.querySelectorAll('[data-testid="node-name"], [data-testid="composition-frame-name"]')].map((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return { text: el.textContent, rect: range.getBoundingClientRect() };
    });
    const paths = [...root.querySelectorAll(".react-flow__edge path")] as SVGPathElement[];
    for (const b of buttons) {
      const br = b.getBoundingClientRect();
      const name = b.getAttribute("aria-label");
      for (const n of nodes) {
        if (n.contains(b)) continue;
        if (over(n.getBoundingClientRect(), br)) found.push(`${name} covers node ${n.getAttribute("data-id")}`);
      }
      for (const p of paths) {
        const len = p.getTotalLength();
        const m = p.getScreenCTM();
        if (!len || !m) continue;
        for (const at of [0, len]) {
          const pt = p.getPointAtLength(at).matrixTransform(m);
          if (pt.x > br.left && pt.x < br.right && pt.y > br.top && pt.y < br.bottom) found.push(`${name} covers a line's end`);
        }
      }
      for (const n of names) {
        if (n.rect.width > 0 && over(n.rect, br)) found.push(`${name} covers the name ${n.text}`);
      }
      // Expand stays inside its collapsed composition, unless zoomed out so
      // far that it is drawn larger than the zoom makes it (then it reaches
      // out past the node's right edge, never over the name).
      const holder = b.closest(".react-flow__node");
      const enlarged = (b as HTMLElement).offsetHeight * zoom < 20 - 0.01;
      if (holder && holder.querySelector('[data-testid="node-name"]') && !enlarged) {
        const hr = holder.getBoundingClientRect();
        if (br.left < hr.left || br.right > hr.right || br.top < hr.top || br.bottom > hr.bottom) found.push(`${name} reaches outside its node`);
      }
    }
    return { buttons: buttons.length, nodes: nodes.length, lines: paths.length, found };
  });
}

async function chooseSize(page: Page, size: "small" | "medium" | "large") {
  await page.getByTestId("settings-button").click();
  await expect(page.getByTestId("settings-panel")).toBeVisible();
  await page.getByTestId("settings-section-appearance").click();
  const control = page.getByTestId("setting-graph-composition-button-size");
  await control.selectOption(size);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-panel")).toBeHidden();
}

test.describe("composition button size (#594)", { tag: "@ci" }, () => {
  test("larger by default; Large is larger, Small the old size; the frame keeps its size; remembered", async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEgo(page);
    const collapse = button(page, /^Collapse composition EM$/);
    await expect(collapse).toBeVisible();

    // The default, at 100%: a comfortable target, larger than before.
    await actualSize(page);
    const medium = await sizeAt100(page, collapse);
    // At 100% it is drawn exactly that size: no enlargement.
    expect(await onScreen(collapse)).toEqual({ width: medium.width, height: medium.height });
    expect(medium).toEqual({ width: 32, height: 30, glyph: 19 });
    expect(medium.width).toBeGreaterThanOrEqual(24);
    expect(medium.height).toBeGreaterThanOrEqual(24);
    expect(medium.width).toBeGreaterThan(OLD.width);
    expect(medium.height).toBeGreaterThan(OLD.height);
    expect(medium.glyph).toBeGreaterThan(OLD.glyph);
    // A real button, with a tooltip.
    expect(await collapse.evaluate((el) => el.tagName)).toBe("BUTTON");
    await expect(collapse).toHaveAttribute("title", /Collapse this composition/);
    const frameMedium = await frameBox(page);

    // Settings search finds it and takes you to it; Large applies at once,
    // and the frame is the same size.
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-search").fill("composition button");
    await page.locator('[data-testid="settings-search-result"][data-setting="graph-composition-button-size"]').click();
    const control = page.getByTestId("setting-graph-composition-button-size");
    await expect(control).toBeInViewport();
    await expect(control).toHaveValue("medium");
    await control.selectOption("large");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-panel")).toBeHidden();
    await expect.poll(async () => (await sizeAt100(page, collapse)).width).toBeGreaterThan(medium.width);
    const large = await sizeAt100(page, collapse);
    expect(large.height).toBeGreaterThan(medium.height);
    expect(large.glyph).toBeGreaterThan(medium.glyph);
    expect(await frameBox(page)).toEqual(frameMedium);

    // Small is the old size.
    await chooseSize(page, "small");
    await expect.poll(async () => (await sizeAt100(page, collapse)).width).toBeCloseTo(OLD.width, 0);
    expect((await sizeAt100(page, collapse)).height).toBeCloseTo(OLD.height, 0);
    expect(await frameBox(page)).toEqual(frameMedium);

    // Remembered over a reload.
    await chooseSize(page, "large");
    expect(await page.evaluate((k) => localStorage.getItem(k), SIZE_KEY)).toBe("large");
    await openEgo(page);
    const again = button(page, /^Collapse composition EM$/);
    await expect(again).toBeVisible();
    // Measured at the zoom the model opens at, scaled to 100%.
    const reloaded = await sizeAt100(page, again);
    expect(reloaded.width).toBeCloseTo(large.width, 0);
    expect(reloaded.height).toBeCloseTo(large.height, 0);
  });

  // Every size, and the largest in both automatic layouts: the suite's Layered,
  // and Like show_graph, which models open in (test-base keeps Layered).
  const CASES = [
    { size: "small", layout: "Layered" },
    { size: "medium", layout: "Like show_graph" },
    { size: "large", layout: "Layered" },
    { size: "large", layout: "Like show_graph" },
  ] as const;
  for (const { size, layout } of CASES) {
    test(`${size}, ${layout}: fold and unfold work, Expand follows the setting, and no button covers a node or a line's end`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.addInitScript(([k, v, showGraph]) => {
        localStorage.setItem(k, v);
        if (showGraph) localStorage.removeItem("psyneuview.graph.layoutDefault");
      }, [SIZE_KEY, size, layout === "Like show_graph"] as const);
      await page.setViewportSize({ width: 1400, height: 900 });
      await openEgo(page);
      await fit(page);
      const open = await covered(page);
      // It looked at something: buttons, nodes and lines.
      expect(open.buttons).toBeGreaterThan(0);
      expect(open.nodes).toBeGreaterThan(10);
      expect(open.lines).toBeGreaterThan(10);
      expect(open.found).toEqual([]);
      // Fitted, every frame button is at least 20 px on screen (#594).
      for (const b of await canvas(page).getByRole("button", { name: /^(Enter|Inset|Collapse) composition / }).all()) {
        await expectAtLeastMinOnScreen(b);
      }
      const frameSize = await sizeAt100(page, button(page, /^Collapse composition EM$/));

      // Fold.
      await Promise.all([loaded(page), button(page, /^Collapse composition EM$/).click()]);
      const expand = button(page, /^Expand composition EM$/);
      await expect(expand).toBeVisible({ timeout: 15_000 });
      await fit(page);
      const expandSize = await sizeAt100(page, expand);
      expect(expandSize.width).toBeCloseTo(frameSize.width, 0);
      expect(expandSize.height).toBeCloseTo(frameSize.height, 0);
      expect(expandSize.glyph).toBe(frameSize.glyph);
      const folded = await covered(page);
      expect(folded.found).toEqual([]);

      // Zoomed out as far as EGO open fits (EM folded fits at about 140%):
      // Expand stops shrinking at 20 px too, and still covers nothing.
      const zoomOut = page.locator(".react-flow__controls-zoomout");
      for (let i = 0; i < 12 && (await zoom(page)) > 0.3; i++) await zoomOut.click();
      expect(await zoom(page)).toBeLessThanOrEqual(0.3);
      await expectAtLeastMinOnScreen(expand);
      expect((await covered(page)).found).toEqual([]);

      // Unfold, zoomed out.
      await Promise.all([loaded(page), expand.click()]);
      await expect(frame(page)).toBeVisible({ timeout: 15_000 });
      await expect(button(page, /^Collapse composition EM$/)).toBeVisible();
    });
  }
});
