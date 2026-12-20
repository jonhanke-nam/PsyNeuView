/**
 * Nothing covers the model while running (#533, design principle 3).
 *
 * Botvinick, stepped through a run at 1440 px with the bottom panel at about
 * half the height (as the owner had it): at every step, no node lies under
 * anything drawn over the canvas (the Legend, the zoom controls, the focus
 * breadcrumb), and the input nodes are wholly on the canvas. The trace bar is
 * no longer an overlay at all: it docks to the top of the bottom panel's
 * frame, under the panel's edge tab, and with the panel collapsed it is a
 * strip at the foot of the graph pane. Either way the canvas ends where it
 * begins. Docked in the panel, the panel grows by the bar's height, so the
 * panel's own content keeps the room it had.
 *
 * The count of nodes under an overlay is the nothing-hidden check for
 * overlays: it must be 0 (src/utils/canvasFreeSpace.ts, nodesUnderOverlays).
 * The notices and the status strip count as overlays too: they never cover a
 * node (and never move the graph, e2e/notices-dont-move-graph.spec.ts).
 */
import { mutatingTest as test, expect, closePalette, openExecution } from "./test-base";
import type { Page } from "@playwright/test";
import path from "path";
import { fileURLToPath } from "url";
import { nodesUnderOverlays, type Box } from "../src/utils/canvasFreeSpace";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MODEL = path.resolve(__dirname, "..", "..", "backend", "reference_models", "Botvinick_conflict_monitoring_model.py");
const INPUTS = ["COLOR INPUT", "WORD INPUT", "TASK INPUT"];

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

/** The canvas, its nodes (by label) and its overlays, on screen. */
async function readCanvas(page: Page) {
  return page.evaluate(() => {
    const box = (r: DOMRect) => ({ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom });
    const canvas = document.querySelector('[data-testid="graph-canvas-viewport"]')!;
    const nodes = [...document.querySelectorAll(".react-flow__node")].map((n) => ({
      id: (n.textContent ?? n.getAttribute("data-id") ?? "").trim(),
      dataId: n.getAttribute("data-id") ?? "",
      ...box(n.getBoundingClientRect()),
    }));
    // The canvas's overlays, and the notices and status strip over the window
    // (#533: they never cover a node either).
    const overlays = [
      ...canvas.querySelectorAll(".react-flow__controls, [data-pnv-canvas-overlay]"),
      ...document.querySelectorAll('[data-testid="notification"], [data-testid="status-bar"]'),
    ]
      .map((o) => box(o.getBoundingClientRect()))
      .filter((b) => b.x1 > b.x0 && b.y1 > b.y0);
    const trace = document.querySelector('[data-testid="trace-bar"]');
    return {
      canvas: box(canvas.getBoundingClientRect()),
      nodes,
      overlays,
      trace: trace ? box(trace.getBoundingClientRect()) : null,
    };
  });
}

const within = (inner: Box, outer: Box, slack = 1) =>
  inner.x0 >= outer.x0 - slack && inner.y0 >= outer.y0 - slack && inner.x1 <= outer.x1 + slack && inner.y1 <= outer.y1 + slack;

async function expectNothingCovered(page: Page, when: string) {
  const c = await readCanvas(page);
  // The trace bar is outside the canvas: never drawn over it.
  expect(c.trace, `${when}: the trace bar is showing`).not.toBeNull();
  const t = c.trace!;
  const apart = t.y0 >= c.canvas.y1 - 1 || t.y1 <= c.canvas.y0 + 1 || t.x0 >= c.canvas.x1 - 1 || t.x1 <= c.canvas.x0 + 1;
  expect(apart, `${when}: the trace bar lies outside the canvas`).toBe(true);
  // No node under an overlay (must be 0).
  expect(nodesUnderOverlays(c.nodes, [...c.overlays, t]), `${when}: nodes under an overlay`).toEqual([]);
  // Every input node wholly on the canvas.
  for (const name of INPUTS) {
    const n = c.nodes.find((x) => x.id.toUpperCase().includes(name));
    expect(n, `${when}: ${name} is drawn`).toBeTruthy();
    expect(within(n!, c.canvas), `${when}: ${name} is wholly on the canvas`).toBe(true);
  }
}

test.describe("nothing covers the model while running (#533)", { tag: "@ci" }, () => {
  test("Botvinick stepped at 1440 px: no node under an overlay, inputs on the canvas", async ({ page }) => {
    test.setTimeout(180_000);
    // The graph and the bottom panel, the panel at about half the height,
    // as in the report; the code editor hidden, as it starts (#189).
    await page.addInitScript(() => {
      localStorage.setItem("psyneuview_layout_inner_sizes", JSON.stringify([45, 55]));
      localStorage.setItem("psyneuview_layout_code_visible", "false");
      localStorage.setItem("psyneuview_layout_bottom_visible", "true");
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await openBotvinick(page);
    await closePalette(page);

    await openExecution(page);
    const runTabBefore = (await page.getByTestId("panel-execution").boundingBox())!.height;
    await page.getByTestId("execution-run").click();
    await expect(page.getByTestId("run-trial-card-1")).toBeVisible({ timeout: 90_000 });
    // A run shows its finished results; Step through brings in the trace bar (#611).
    await page.getByTestId("run-step-through").click();

    // Docked to the top of the panel's frame.
    const bar = page.getByTestId("trace-bar");
    await expect(bar).toBeVisible();
    // The panel grows by the bar's height: its own content keeps its room
    // (a walkthrough's small panel had none left to click in).
    await expect
      .poll(async () => Math.abs((await page.getByTestId("panel-execution").boundingBox())!.height - runTabBefore))
      .toBeLessThanOrEqual(2);
    await expect(bar).toHaveAttribute("data-dock", "panel");
    const panelTop = (await page.locator("#pnv-pane-bottom").boundingBox())!.y;
    expect(Math.abs((await bar.boundingBox())!.y - panelTop)).toBeLessThanOrEqual(1);
    // The panel's edge tab is still the topmost thing at its centre (#530).
    const tab = (await page.getByTestId("bottom-panel-collapse").boundingBox())!;
    const topmost = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x, y)?.closest('[data-testid="bottom-panel-collapse"]') !== null,
      [tab.x + tab.width / 2, tab.y + tab.height / 2],
    );
    expect(topmost, "the edge tab is not under the trace bar").toBe(true);

    await page.locator(".react-flow__controls-fitview").click();
    await page.waitForTimeout(400);
    for (let i = 0; i < 4; i++) {
      await page.getByTestId("trace-next-step").click();
      await page.waitForTimeout(150);
      await expectNothingCovered(page, `step ${i + 1}`);
    }

    // Collapse the panel: the bar moves to the foot of the graph pane.
    await page.getByTestId("bottom-panel-collapse").click();
    await expect(bar).toHaveAttribute("data-dock", "canvas");
    await page.waitForTimeout(500);
    await page.locator(".react-flow__controls-fitview").click();
    await page.waitForTimeout(400);
    await page.getByTestId("trace-next-step").click();
    await page.waitForTimeout(150);
    await expectNothingCovered(page, "panel collapsed");
  });
});
