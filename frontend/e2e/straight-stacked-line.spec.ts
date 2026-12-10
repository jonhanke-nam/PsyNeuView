/**
 * A line between two stacked nodes is straight, centre to centre (#694).
 *
 * A new model started from Simple pathway has two nodes, input_node and
 * output_node, one above the other, joined by one projection. The simplest
 * correct drawing is a straight vertical line from one centre to the other.
 * Before #694, Like show_graph drew it a few units left of both centres and
 * slightly bent: it kept Graphviz's own course, whose ends sit where
 * show_graph's smaller ovals put them and whose control points wobble a
 * little off the straight line.
 *
 * Checked in each layout a new model can be shown in: Like show_graph (the
 * default), Auto Layered, and Custom (a node moved by hand, then put back
 * under the other). In each, the line's points all lie on its chord, and the
 * chord passes through both nodes' centres, within 1 px.
 */
import { mutatingTest as test, expect, closePalette } from "./test-base";
import type { Page } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 900 } });

const layoutSelect = (page: Page) =>
  page.locator("select").filter({ has: page.locator("option", { hasText: "Like show_graph" }) }).first();

/** Wait until two reads of the canvas a moment apart agree. */
async function settled(page: Page) {
  await expect(page.getByTestId("busy-wheel")).toHaveCount(0, { timeout: 60000 }).catch(() => {});
  const read = () =>
    page
      .getByTestId("graph-canvas")
      .locator(".react-flow__node, path.react-flow__edge-path")
      .evaluateAll((els) => els.map((el) => (el.tagName === "path" ? el.getAttribute("d") : (el as HTMLElement).style.transform)));
  let last = JSON.stringify(await read());
  for (let i = 0; i < 25; i++) {
    await page.waitForTimeout(300);
    const now = JSON.stringify(await read());
    if (now === last) break;
    last = now;
  }
}

interface Reading {
  d: string;
  /** The largest distance of any point of the path from its chord, in flow units. */
  offChord: number;
  /** How far each node's centre lies from the chord's line, in flow units. */
  sourceOff: number;
  targetOff: number;
  /** The centres' horizontal difference (0 when stacked). */
  dx: number;
}

/** The one line's course and the two nodes' centres, in flow units. */
async function read(page: Page): Promise<Reading> {
  return page.getByTestId("graph-canvas").evaluate((canvas) => {
    const centre = (name: string) => {
      const el = canvas.querySelector<HTMLElement>(`.react-flow__node[data-id="${name}"]`);
      if (!el) throw new Error(`no node ${name}`);
      const m = /translate\(\s*([-\d.]+)px,\s*([-\d.]+)px\)/.exec(el.style.transform);
      if (!m) throw new Error(`no position for ${name}`);
      return { x: Number(m[1]) + el.offsetWidth / 2, y: Number(m[2]) + el.offsetHeight / 2 };
    };
    const path = canvas.querySelector<SVGPathElement>("path.react-flow__edge-path");
    if (!path) throw new Error("no line");
    const d = path.getAttribute("d") ?? "";
    const nums = (d.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i + 1 < nums.length; i += 2) pts.push({ x: nums[i], y: nums[i + 1] });
    const [a, b] = [pts[0], pts[pts.length - 1]];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const off = (p: { x: number; y: number }) => Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / len;
    const s = centre("input_node");
    const t = centre("output_node");
    return {
      d,
      offChord: Math.max(...pts.map(off)),
      sourceOff: off(s),
      targetOff: off(t),
      dx: t.x - s.x,
    };
  });
}

// PNV_694_SHOTS=<folder>: also save a picture of the canvas in each layout
// (the review screenshots, before and after).
const SHOTS = process.env.PNV_694_SHOTS;
async function shot(page: Page, name: string) {
  if (SHOTS) await page.getByTestId("graph-canvas").screenshot({ path: `${SHOTS}/${name}.png` });
}

function expectStraightAndCentred(r: Reading, where: string) {
  console.log(`[#694] ${where}: ${JSON.stringify(r)}`);
  expect.soft(Math.abs(r.dx), `${where}: the nodes are stacked`).toBeLessThan(1);
  expect.soft(r.offChord, `${where}: every point of the line is on its chord (${r.d})`).toBeLessThan(1);
  expect.soft(r.sourceOff, `${where}: the line passes through input_node's centre`).toBeLessThan(1);
  expect.soft(r.targetOff, `${where}: the line passes through output_node's centre`).toBeLessThan(1);
}

test("a new model's line is straight and centre to centre in every layout", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/");
  await closePalette(page);
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-new-model").click();
  // A blank new model has no line to check, so start from Simple pathway
  // (input_node -> output_node), as the building tutorial does (#704).
  const dialog = page.getByTestId("prompt-modal");
  const prompt = dialog.getByTestId("prompt-modal-input");
  await prompt.fill("straight_line_694");
  await dialog.getByRole("radio", { name: /Simple pathway/ }).check();
  await prompt.press("Enter");
  await expect(page.getByTestId("model-name")).toContainText("straight_line_694", { timeout: 60_000 });
  await expect(page.locator('.react-flow__node[data-id="output_node"]')).toBeVisible({ timeout: 60_000 });
  await settled(page);

  // Auto Layered (the test profile's default; the app's own is Like show_graph).
  if ((await layoutSelect(page).inputValue()) !== "layered") {
    await layoutSelect(page).selectOption("layered");
    await settled(page);
  }
  await shot(page, "2-layered");
  expectStraightAndCentred(await read(page), "Layered");

  // Like show_graph.
  const asked = page
    .waitForRequest((r) => r.url().includes("/api/model/show-graph") && r.method() === "POST", { timeout: 3000 })
    .catch(() => null);
  await layoutSelect(page).selectOption("showgraph");
  const request = await asked;
  if (request) await request.response();
  await settled(page);
  await shot(page, "1-like-show-graph");
  expectStraightAndCentred(await read(page), "Like show_graph");

  // Custom: the layout kept as it is, then input_node moved aside by hand
  // and back under output_node, so the router draws the line.
  await page.getByRole("button", { name: /^Layout: Auto$/ }).click();
  await expect(page.getByRole("button", { name: /^Layout: Custom$/ })).toBeVisible({ timeout: 15_000 });
  await settled(page);
  await shot(page, "3-custom-as-laid-out");
  expectStraightAndCentred(await read(page), "Custom, as laid out");
  const node = page.locator('.react-flow__node[data-id="input_node"]');
  const drag = async (dx: number) => {
    const box = (await node.boundingBox())!;
    const [gx, gy] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(gx, gy);
    await page.mouse.down();
    await page.mouse.move(gx + dx / 2, gy, { steps: 4 });
    await page.mouse.move(gx + dx, gy, { steps: 4 });
    await page.mouse.up();
    await settled(page);
  };
  const xOf = () => node.evaluate((el) => (el as HTMLElement).style.transform);
  const start = await xOf();
  await drag(150);
  expect(await xOf(), "the drag moved input_node").not.toBe(start);
  await drag(-150);
  await shot(page, "4-custom-after-a-drag");
  // Back where it was: Custom keeps a position to the pixel the drag ends on.
  // Line the check up on where the nodes are now.
  const r = await read(page);
  if (Math.abs(r.dx) < 1) expectStraightAndCentred(r, "Custom, after a drag back");
  else {
    console.log(`[#694] Custom: nodes ${r.dx.toFixed(2)} apart after the drag back: ${JSON.stringify(r)}`);
    expect.soft(r.offChord, "Custom: the line is straight").toBeLessThan(1);
    expect.soft(r.sourceOff, "Custom: through input_node's centre").toBeLessThan(1);
    expect.soft(r.targetOff, "Custom: through output_node's centre").toBeLessThan(1);
  }
});
