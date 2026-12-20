/**
 * The canvas re-fits when its space changes (#533), as the show_graph tab
 * does (#528).
 *
 * Botvinick at 1440 px with the bottom panel open:
 *  - dragging the panel taller re-fits the graph to the smaller canvas: every
 *    node on it, none under an overlay, and the graph filling it again;
 *  - starting a trace with the panel folded adds the trace strip at the
 *    graph's foot, and the graph re-fits above it;
 *  - once the user has zoomed, their view is kept: a resize that covers
 *    nothing leaves zoom and position alone, and one that covers what they
 *    could see nudges it back into view at the same zoom;
 *  - Fit hands the view back, and the next resize re-fits again.
 */
import { mutatingTest as test, expect, closePalette, openExecution } from "./test-base";
import type { Page } from "@playwright/test";
import path from "path";
import { fileURLToPath } from "url";
import { nodesUnderOverlays, type Box } from "../src/utils/canvasFreeSpace";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MODEL = path.resolve(__dirname, "..", "..", "backend", "reference_models", "Botvinick_conflict_monitoring_model.py");

async function openBotvinick(page: Page) {
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(MODEL);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/model/load") && r.ok(), { timeout: 60_000 }),
    prompt.press("Enter"),
  ]);
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
}

/** The canvas, the nodes, the overlays and the viewport's [x, y, zoom]. */
async function readCanvas(page: Page) {
  return page.evaluate(() => {
    const box = (r: DOMRect) => ({ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom });
    const canvas = document.querySelector('[data-testid="graph-canvas-viewport"]')!;
    const nodes = [...document.querySelectorAll(".react-flow__node")].map((n) => ({
      id: n.getAttribute("data-id") ?? "",
      ...box(n.getBoundingClientRect()),
    }));
    const overlays = [...canvas.querySelectorAll(".react-flow__controls, [data-pnv-canvas-overlay]")]
      .map((o) => box(o.getBoundingClientRect()))
      .filter((b) => b.x1 > b.x0 && b.y1 > b.y0);
    const m = new DOMMatrix(getComputedStyle(document.querySelector(".react-flow__viewport")!).transform);
    return { canvas: box(canvas.getBoundingClientRect()), nodes, overlays, view: [m.e, m.f, m.a] as [number, number, number] };
  });
}

type Read = Awaited<ReturnType<typeof readCanvas>>;
const within = (inner: Box, outer: Box, slack = 1) =>
  inner.x0 >= outer.x0 - slack && inner.y0 >= outer.y0 - slack && inner.x1 <= outer.x1 + slack && inner.y1 <= outer.y1 + slack;

function expectFitted(c: Read, when: string) {
  for (const n of c.nodes) expect(within(n, c.canvas), `${when}: ${n.id} wholly on the canvas`).toBe(true);
  expect(nodesUnderOverlays(c.nodes, c.overlays), `${when}: nodes under an overlay`).toEqual([]);
  // Filled again: the nodes span most of the canvas one way or the other.
  const x0 = Math.min(...c.nodes.map((n) => n.x0));
  const x1 = Math.max(...c.nodes.map((n) => n.x1));
  const y0 = Math.min(...c.nodes.map((n) => n.y0));
  const y1 = Math.max(...c.nodes.map((n) => n.y1));
  const fill = Math.max((x1 - x0) / (c.canvas.x1 - c.canvas.x0), (y1 - y0) / (c.canvas.y1 - c.canvas.y0));
  expect(fill, `${when}: the graph fills the canvas`).toBeGreaterThan(0.7);
}

/** Drag the bottom panel's top edge by `dy` px (negative: taller panel). */
async function dragPanelEdge(page: Page, dy: number) {
  const line = (await page.getByTestId("bottom-panel-handle").boundingBox())!;
  // Away from the centred tab, which toggles the panel.
  const x = line.x + line.width * 0.25;
  const y = line.y + line.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + dy / 2, { steps: 4 });
  await page.mouse.move(x, y + dy, { steps: 4 });
  await page.mouse.up();
}

/** Wait until two reads of the view a moment apart agree. */
async function settledView(page: Page) {
  let last = JSON.stringify((await readCanvas(page)).view);
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(150);
    const now = JSON.stringify((await readCanvas(page)).view);
    if (now === last) break;
    last = now;
  }
  return readCanvas(page);
}

test.describe("the canvas re-fits when its space changes (#533)", { tag: "@ci" }, () => {
  test("re-fits on a panel resize and a trace strip; keeps a zoomed view, nudging it only when covered", async ({ page }) => {
    test.setTimeout(180_000);
    await page.addInitScript(() => {
      localStorage.setItem("psyneuview_layout_code_visible", "false");
      localStorage.setItem("psyneuview_layout_bottom_visible", "true");
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await openBotvinick(page);
    await closePalette(page);
    await page.locator(".react-flow__controls-fitview").click();
    const start = await settledView(page);
    expectFitted(start, "opened");

    // A taller panel: the canvas shrinks and the graph re-fits to it.
    await dragPanelEdge(page, -250);
    const taller = await settledView(page);
    expect(taller.canvas.y1 - taller.canvas.y0).toBeLessThan(start.canvas.y1 - start.canvas.y0 - 200);
    expectFitted(taller, "after the panel was dragged taller");
    expect(taller.view[2], "zoomed out to fit the smaller canvas").toBeLessThan(start.view[2]);

    // A trace started with the panel folded: its strip takes the graph's foot.
    await openExecution(page);
    await page.getByTestId("execution-run").click();
    await expect(page.getByTestId("run-trial-card-1")).toBeVisible({ timeout: 90_000 });
    // A run shows its finished results; Step through starts the trace (#611).
    await page.getByTestId("run-step-through").click();
    await page.getByTestId("bottom-panel-collapse").click();
    await expect(page.getByTestId("trace-bar")).toHaveAttribute("data-dock", "canvas");
    const folded = await settledView(page);
    const strip = (await page.getByTestId("trace-bar").boundingBox())!;
    expect(folded.canvas.y1).toBeLessThanOrEqual(strip.y + 1);
    expectFitted(folded, "with the trace strip at the graph's foot");
    await page.getByTestId("bottom-panel-collapse").click();
    await expect(page.getByTestId("trace-bar")).toHaveAttribute("data-dock", "panel");
    expectFitted(await settledView(page), "panel open again");

    // The user zooms in: their view is theirs now.
    await page.locator(".react-flow__controls-zoomin").click();
    await page.locator(".react-flow__controls-zoomin").click();
    const zoomed = await settledView(page);
    const seen = zoomed.nodes.filter((n) => within(n, zoomed.canvas, 0)).map((n) => n.id);
    expect(seen.length, "some nodes in view after zooming in").toBeGreaterThan(0);

    // A shorter panel covers nothing they saw: the view stays exactly.
    await dragPanelEdge(page, 80);
    const grown = await settledView(page);
    expect(grown.view).toEqual(zoomed.view);

    // A much taller panel covers some of what they saw: nudged back into
    // view, at the same zoom. What they saw is what was wholly on the canvas
    // just before, with the shorter panel, as the app reckons it: the bigger
    // canvas may have shown more (as it does with Botvinick's three rows, #860).
    const seenBefore = grown.nodes.filter((n) => within(n, grown.canvas, 0)).map((n) => n.id);
    await dragPanelEdge(page, -330);
    const nudged = await settledView(page);
    expect(nudged.view[2], "the user's zoom is kept").toBeCloseTo(zoomed.view[2], 5);
    const room = nudged.canvas.y1 - nudged.canvas.y0;
    const seenBoxes = nudged.nodes.filter((n) => seenBefore.includes(n.id));
    const span = Math.max(...seenBoxes.map((n) => n.y1)) - Math.min(...seenBoxes.map((n) => n.y0));
    if (span <= room - 10) {
      for (const n of seenBoxes) expect(within(n, nudged.canvas), `${n.id} nudged back into view`).toBe(true);
    }

    // Fit hands the view back: the next resize re-fits.
    await page.locator(".react-flow__controls-fitview").click();
    await settledView(page);
    await dragPanelEdge(page, 200);
    expectFitted(await settledView(page), "after Fit and a resize");
  });
});
