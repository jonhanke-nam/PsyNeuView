import { mutatingTest as test, expect, layoutSwitchFrom, layoutStyleControl, answeringOk, pickLayoutStyle } from "./test-base";
import path from "path";
import { fileURLToPath } from "url";
import type { Page } from "@playwright/test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// A demo with no saved layout: it opens in Auto.
const DEMO = path.resolve(__dirname, "../../backend/demos/feedforward_network.py");

/**
 * #23: in the "Like show_graph" layout, edges follow show_graph's own courses
 * (marked `pnv-edge-showgraph`), and a node moved by hand hands its edges back
 * to normal routing while the others keep theirs.
 */
test("Like show_graph draws edges along show_graph's courses until a node moves @ci", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("app-toolbar")).toBeVisible({ timeout: 30000 });
  await page.getByTestId("open-menu").click();
  await page.getByTestId("file-menu-open").click(); // the catalogs are in File ▸ Open (#712)
  await page.getByText("Stroop — Basic", { exact: true }).first().click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60000 });

  const curved = page.locator(".react-flow__edge path.pnv-edge-showgraph");
  const edges = page.locator(".react-flow__edge");
  await expect(curved).toHaveCount(0);

  // Stroop — Basic opens in its custom layout. Picking Standard in
  // Automatic ▾ switches to Automatic (#607).
  await pickLayoutStyle(page, "showgraph");
  await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-mode", "auto");
  // Every Stroop projection is one show_graph draws.
  const total = await edges.count();
  expect(total).toBeGreaterThan(0);
  await expect(curved).toHaveCount(total, { timeout: 30000 });

  // Nodes move only in Custom: back to the custom layout, rearranged in the
  // Standard style (Custom ▾ ▸ Rearrange, which asks first; #607).
  await layoutSwitchFrom(page, "auto").click();
  await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-mode", "custom");
  await rearrange(page);
  await expect(curved).toHaveCount(total, { timeout: 30000 });
  // #744: the view is fitted to the new layout a moment after it is drawn
  // (50 ms and a frame or two; 100-200 ms on a busy machine). A box read
  // before that is the old view's, and the press then lands on empty canvas
  // and pans instead of dragging the node.
  await viewSettled(page);

  // Drag one input node aside: its one edge goes back to normal routing.
  const node = page.locator('.react-flow__node[data-id="color_input"]');
  const box = (await node.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 160, box.y + box.height / 2 + 40, { steps: 8 });
  await page.mouse.up();
  await expect(curved).toHaveCount(total - 1);

  // Any other layout clears the courses.
  await layoutStyleControl(page).selectOption("layered");
  await expect(curved).toHaveCount(0);
});

/** Custom ▾ ▸ Rearrange, answering its question. */
async function rearrange(page: Page) {
  await page.getByTestId("layout-custom-menu-button").click();
  await answeringOk(page, () => page.getByTestId("layout-reset").click());
}

// A node's place on the canvas, in the graph's own coordinates (its drawn
// place moves with the view; this doesn't).
async function flowPosition(page: import("@playwright/test").Page, id: string) {
  return page.locator(`.react-flow__node[data-id="${id}"]`).evaluate((el) => {
    const m = /translate\(\s*([-\d.]+)px,\s*([-\d.]+)px\)/.exec((el as HTMLElement).style.transform);
    return { x: Number(m?.[1]), y: Number(m?.[2]) };
  });
}

/**
 * Open Stroop — Basic, and hold show_graph's answers until `release` is called.
 * `standard`: with Standard as the style, so show_graph is asked as it opens,
 * and held from the first answer.
 */
async function openWithShowGraphHeld(page: import("@playwright/test").Page, { standard = false } = {}) {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let answered!: () => void;
  const ready = new Promise<void>((r) => (answered = r));
  const hold = async () =>
    page.route("**/api/model/show-graph", async (route) => {
      const response = await route.fetch();
      answered();
      await held;
      await route.fulfill({ response });
    });
  if (standard) {
    await page.addInitScript(() => localStorage.setItem("psyneuview.graph.layoutDefault", "showgraph"));
    await hold();
  }
  await page.goto("/");
  await expect(page.getByTestId("app-toolbar")).toBeVisible({ timeout: 30000 });
  await page.getByTestId("open-menu").click();
  await page.getByTestId("file-menu-open").click(); // the catalogs are in File ▸ Open (#712)
  await page.getByText("Stroop — Basic", { exact: true }).first().click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60000 });
  if (!standard) await hold();
  return { release, ready };
}

/**
 * #501: show_graph's answer can take a second or two on a slow machine. One
 * that came back while a node was being dragged redrew the graph and the drag
 * was lost. Its answer is held here until the drag is under way: the drag
 * lands, and the moved node's edge goes back to normal routing while the
 * others take show_graph's courses.
 */
test("show_graph's answer arriving mid-drag doesn't cancel the drag @ci", async ({ page }) => {
  // Held until the drag below has begun. Standard is the style, so show_graph
  // is asked as the model opens; its answer is held from the start.
  const { release, ready } = await openWithShowGraphHeld(page, { standard: true });
  const curved = page.locator(".react-flow__edge path.pnv-edge-showgraph");
  const total = await page.locator(".react-flow__edge").count();
  expect(total).toBeGreaterThan(1);

  // Stroop — Basic opens in its custom layout, where nodes move: Custom ▾ ▸
  // Rearrange in the Standard style waits for show_graph's answer (#607).
  await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-mode", "custom");
  await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-style", "showgraph");
  await ready;
  await rearrange(page);
  const busy = page.getByTestId("busy-indicator");
  await expect(busy).toHaveAttribute("data-visible", "true", { timeout: 10000 });
  await expect(curved).toHaveCount(0);

  const node = page.locator('.react-flow__node[data-id="color_input"]');
  const start = await flowPosition(page, "color_input");
  const zoom = await page.locator(".react-flow__viewport").evaluate((el) => {
    const m = /scale\(\s*([-\d.]+)\)/.exec((el as HTMLElement).style.transform);
    return Number(m?.[1] ?? 1);
  });
  const box = (await node.boundingBox())!;
  const [x0, y0] = [box.x + box.width / 2, box.y + box.height / 2];
  // Towards the middle of the canvas: near its edge, the canvas scrolls
  // under a held drag and the node goes further than the pointer.
  const pane = (await page.locator(".react-flow").boundingBox())!;
  const dx = Math.sign(pane.x + pane.width / 2 - x0) * 120;
  const dy = Math.sign(pane.y + pane.height / 2 - y0) * 60;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x0 + dx / 2, y0 + dy / 2, { steps: 6 });

  // The answer lands mid-drag and is worked out (the wheel stops), but the
  // graph isn't redrawn under the pointer: that waits for the drop.
  release();
  await expect(busy).toHaveAttribute("data-visible", "false", { timeout: 30000 });
  await page.mouse.move(x0 + dx, y0 + dy, { steps: 6 });
  await expect(curved).toHaveCount(0);
  const lastHeld = await flowPosition(page, "color_input");
  await page.mouse.up();

  // The other nodes take show_graph's places and courses; the dragged one
  // stays where it was dropped, its edge drawn by normal routing.
  await expect(curved).toHaveCount(total - 1, { timeout: 30000 });
  const end = await flowPosition(page, "color_input");
  // Where it was let go of, and moved by the drag (most of the way: React
  // Flow starts the drag a few pixels in), not put back or sent to
  // show_graph's place.
  expect(Math.abs(end.x - lastHeld.x)).toBeLessThan(1);
  expect(Math.abs(end.y - lastHeld.y)).toBeLessThan(1);
  expect((end.x - start.x) / (dx / zoom)).toBeGreaterThan(0.75);
  expect((end.y - start.y) / (dy / zoom)).toBeGreaterThan(0.75);
});

/**
 * #501, what failed on CI: picking a layout fits the view for the next moment
 * and a half, and show_graph's answer took longer on the CI runner. The graph
 * moved after the view was fitted, mostly off-screen, and the drag that
 * followed grabbed empty canvas. The view now follows the layout when it
 * lands.
 */
test("a slow show_graph answer still shows the whole graph @ci", async ({ page }) => {
  const { release, ready } = await openWithShowGraphHeld(page);
  const curved = page.locator(".react-flow__edge path.pnv-edge-showgraph");
  const total = await page.locator(".react-flow__edge").count();

  await layoutStyleControl(page).selectOption("showgraph");
  await ready;
  // Longer than the view keeps fitting a newly picked layout (1.5 s).
  await page.waitForTimeout(2500);
  release();
  await expect(curved).toHaveCount(total, { timeout: 30000 });

  // Every node ends up inside the canvas.
  await expectAllNodesInView(page);
});

/** Every node is drawn inside the canvas. */
async function expectAllNodesInView(page: Page) {
  const pane = (await page.locator(".react-flow").boundingBox())!;
  await expect
    .poll(async () => {
      const boxes = await page.locator(".react-flow__node").evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height })),
      );
      return boxes.filter(
        (b) => b.x < pane.x || b.y < pane.y || b.x + b.w > pane.x + pane.width || b.y + b.h > pane.y + pane.height,
      ).length;
    }, { timeout: 10000 })
    .toBe(0);
}

/** Open the demo in Auto, Like show_graph, with show_graph's answer held until `release`. */
async function openInAutoWithShowGraphHeld(page: Page) {
  // Models open in show_graph's arrangement: since #913 a developer style, chosen here (the default is Standard).
  await page.addInitScript(() => localStorage.setItem("psyneuview.graph.layoutDefault", "showgraph"));
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let answered!: () => void;
  const ready = new Promise<void>((r) => (answered = r));
  await page.route("**/api/model/show-graph", async (route) => {
    const response = await route.fetch();
    answered();
    await held;
    await route.fulfill({ response });
  });
  await page.goto("/");
  await expect(page.getByTestId("app-toolbar")).toBeVisible({ timeout: 30000 });
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(DEMO);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60000 });
  await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-style", "showgraph");
  await expect(layoutSwitchFrom(page, "auto")).toBeVisible();
  await ready;
  return release;
}

const viewport = (page: Page) =>
  page.locator(".react-flow__viewport").evaluate((el) => (el as HTMLElement).style.transform);

/** The view has stopped moving: the same on two readings 300 ms apart. */
async function viewSettled(page: Page) {
  let before = "";
  await expect
    .poll(async () => {
      const now = await viewport(page);
      const settled = now !== "" && now === before;
      before = now;
      return settled;
    }, { intervals: [300], timeout: 10000 })
    .toBe(true);
}

/**
 * #501: the same for a model opened in Auto. Its show_graph layout landing
 * after the view stopped fitting the newly opened graph fits the view, so
 * nothing is left off-screen...
 */
test("a slow show_graph answer after an open in Auto still shows the whole graph @ci", async ({ page }) => {
  const release = await openInAutoWithShowGraphHeld(page);
  // Longer than the view keeps fitting a newly opened graph (1.5 s).
  await page.waitForTimeout(2500);
  release();
  // Attached, not visible: a straight up-and-down line has an empty box,
  // which Playwright counts as hidden (#694).
  await expect(page.locator(".react-flow__edge path.pnv-edge-showgraph").first()).toBeAttached({ timeout: 30000 });
  await expectAllNodesInView(page);
});

/** ...unless the user has panned or zoomed since the open: the view is theirs. */
test("a slow show_graph answer leaves a view the user moved alone @ci", async ({ page }) => {
  const release = await openInAutoWithShowGraphHeld(page);
  await page.waitForTimeout(2500);
  // Zoom out a little with the wheel, over the canvas.
  const pane = (await page.locator(".react-flow").boundingBox())!;
  await page.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2);
  await page.mouse.wheel(0, 200);
  await expect.poll(() => viewport(page)).not.toBe("");
  let before = "";
  await expect
    .poll(async () => {
      const now = await viewport(page);
      const settled = now === before;
      before = now;
      return settled;
    }, { intervals: [300] })
    .toBe(true);

  release();
  // Attached, not visible: a straight up-and-down line has an empty box,
  // which Playwright counts as hidden (#694).
  await expect(page.locator(".react-flow__edge path.pnv-edge-showgraph").first()).toBeAttached({ timeout: 30000 });
  // Long enough for a fit to have happened (it runs 50 ms after the layout).
  await page.waitForTimeout(1000);
  expect(await viewport(page)).toBe(before);
});
