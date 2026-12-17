/**
 * Fit fills the canvas (#54).
 *
 * After Fit, the drawn graph (nodes and edge courses) fills the canvas in
 * whichever direction limits it, less a small even margin, and sits centred
 * in both directions. A wide graph (EGO, Like show_graph) is limited by the
 * canvas's width, so it should span nearly all of it; the space left above
 * and below is just what the graph's shape leaves over. Fit used to pad by
 * 20% of the canvas on each axis, so a wide graph got only ~83% of the width.
 *
 * PW_FIT_SCREENSHOT_DIR, if set, saves a picture of the fitted canvas there.
 */
import { mutatingTest as test, expect } from "./test-base";
import path from "path";
import { fileURLToPath } from "url";
import { fixturePath } from "./fixtures";
import { openModel, settledBoxes } from "./showGraphViews";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MODELS_DIR = path.resolve(__dirname, "..", "..", "backend", "reference_models");
const EGO = "Giallanza2024_ego_study2.py";

test("Fit: a wide graph fills the canvas's width and is centred (#54)", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1800, height: 1100 });
  await page.goto("/");
  // Fold the Components panel to its strip, for a canvas big enough to see
  // the margins (it is never hidden, #553).
  await page.getByTestId("palette-fold").click();
  await expect(page.getByTestId("palette-strip-expand")).toBeVisible();

  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(path.join(MODELS_DIR, EGO));
  await prompt.press("Enter");
  const canvas = page.getByTestId("graph-canvas");
  await expect(canvas.locator(".react-flow__node").first()).toBeVisible({ timeout: 60000 });
  const layout = page
    .locator("select")
    .filter({ has: page.locator("option", { hasText: "Like show_graph" }) })
    .first();
  if ((await layout.inputValue()) !== "showgraph") {
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/model/show-graph") && r.ok(), { timeout: 60000 }),
      layout.selectOption({ label: "Like show_graph" }),
    ]);
  }
  await page.waitForTimeout(1500);

  await canvas.locator(".react-flow__controls-fitview").click();
  await page.waitForTimeout(300);

  const pane = (await canvas.locator(".react-flow").boundingBox())!;
  const box = await canvas
    .locator(".react-flow__node, .react-flow__edge-path")
    .evaluateAll((els) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        x0 = Math.min(x0, r.left);
        y0 = Math.min(y0, r.top);
        x1 = Math.max(x1, r.right);
        y1 = Math.max(y1, r.bottom);
      }
      return { x0, y0, x1, y1 };
    });

  if (process.env.PW_FIT_SCREENSHOT_DIR) {
    await canvas.screenshot({ path: path.join(process.env.PW_FIT_SCREENSHOT_DIR, "ego-after-fit.png") });
  }

  const left = box.x0 - pane.x;
  const right = pane.x + pane.width - box.x1;
  const top = box.y0 - pane.y;
  const bottom = pane.y + pane.height - box.y1;
  const spanX = (box.x1 - box.x0) / pane.width;
  const spanY = (box.y1 - box.y0) / pane.height;
  const margins = `left ${left.toFixed(0)}, right ${right.toFixed(0)}, top ${top.toFixed(0)}, bottom ${bottom.toFixed(0)} px`;

  // Nothing cut off (#52, #62).
  expect(Math.min(left, right, top, bottom), margins).toBeGreaterThanOrEqual(-1);
  // EGO is wide: the width limits it, and it spans nearly all of it.
  expect(spanX, `width spanned; ${margins}`).toBeGreaterThan(spanY);
  expect(spanX, `width spanned; ${margins}`).toBeGreaterThanOrEqual(0.9);
  // Centred both ways (the drawn curves can stray a few px from the points
  // Fit frames, so allow 2% of the canvas).
  expect(Math.abs(left - right), margins).toBeLessThanOrEqual(pane.width * 0.02);
  expect(Math.abs(top - bottom), margins).toBeLessThanOrEqual(pane.height * 0.02);
});

// A rebuilt graph's nodes have no size until the browser has measured them.
// Fit in that moment centered their corners, and the view stayed like that.
test("Fit pressed while the graph is being rebuilt centers the nodes, not their corners (#818)", { tag: "@ci" }, async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __holdSizes: boolean; __letSizesGo: () => void };
    const waiting: (() => void)[] = [];
    w.__holdSizes = false;
    w.__letSizesGo = () => {
      w.__holdSizes = false;
      for (const go of waiting.splice(0)) go();
    };
    const Native = window.ResizeObserver;
    window.ResizeObserver = class extends Native {
      constructor(seen: ResizeObserverCallback) {
        super((entries, self) => (w.__holdSizes ? void waiting.push(() => seen(entries, self)) : seen(entries, self)));
      }
    };
  });
  await page.goto("/");
  await openModel(page, fixturePath("two_mech_projection"));
  await settledBoxes(page);
  const nodes = page.getByTestId("graph-canvas").locator(".react-flow__node");
  const fit = page.getByTestId("graph-canvas").locator(".react-flow__controls-fitview");
  const middle = () =>
    nodes.evaluateAll((els) => {
      const r = els.map((el) => el.getBoundingClientRect());
      const of = (a: number[], b: number[]) => Math.round((Math.min(...a) + Math.max(...b)) / 2);
      return { x: of(r.map((b) => b.left), r.map((b) => b.right)), y: of(r.map((b) => b.top), r.map((b) => b.bottom)) };
    });
  await fit.click();
  const before = await middle();

  await page.evaluate(() => void ((window as unknown as { __holdSizes: boolean }).__holdSizes = true));
  await page.getByRole("button", { name: /^Layout: Auto$/ }).click();
  // Drawn again, and not measured: React Flow keeps them out of sight.
  await expect(nodes.first()).toBeHidden();
  await fit.click();
  await page.evaluate(() => (window as unknown as { __letSizesGo: () => void }).__letSizesGo());
  await expect(nodes.first()).toBeVisible();
  await settledBoxes(page);
  expect(await middle()).toEqual(before);
});
