/**
 * Expanding a node makes room for it, and folding it puts everything back
 * (#866).
 *
 * On Cohen & Huston's horse race, expanding RESPONSE (a double circle) grew it
 * in place over WORDS HIDDEN, WORDS_INPUT and the arrows between them. Now the
 * nodes around an expanded node are drawn aside, as far as it needs, and drawn
 * back when it folds; the layout, and the layout file, never change.
 *
 * - Each double circle in turn: expanded, nothing overlaps; folded, every
 *   node is back where it was, to the pixel.
 * - In an expanded node, a port renamed letter by letter and then saved (the
 *   model reloads while it is expanded): no endless update loop (React error
 *   #185, as in #862), nothing overlaps, and folding still puts everything
 *   back.
 * - Settings ▸ Appearance ▸ Expanded nodes ▸ Rounded box: the node is drawn as
 *   a box, narrower than the circle, with all its text, and still covers
 *   nothing.
 * - The layout file is the same after all of it.
 *
 * Set EXPAND_ROOM_SHOTS to a folder to also save a picture of each expanded node.
 */
import { mutatingTest as test, expect, closePalette, fitGraph, canvasNode } from "./test-base";
import type { Page } from "@playwright/test";
import { copyFileSync, mkdtempSync, readFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";
import { readGeometry } from "./nothingHiddenRead";

const REF = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "backend", "reference_models");
const MODEL = "Cohen_Huston1994_horse_race.py";
const LAYOUT = "Cohen_Huston1994_horse_race.pnlview.json";
const SHOTS = process.env.EXPAND_ROOM_SHOTS;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.getByTestId("graph-canvas").screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

type Box = { id: string; x0: number; y0: number; x1: number; y1: number };

async function boxes(page: Page): Promise<Box[]> {
  const g = await readGeometry(page);
  return g.nodes.filter((n) => !n.frame).map(({ id, x0, y0, x1, y1 }) => ({ id, x0, y0, x1, y1 }));
}

/** Pairs of nodes whose boxes overlap by more than a pixel each way. */
function overlapping(bs: Box[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < bs.length; i++)
    for (let j = i + 1; j < bs.length; j++) {
      const [a, b] = [bs[i], bs[j]];
      const dx = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const dy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      if (dx > 1 && dy > 1) out.push([a.id, b.id].sort().join(" / "));
    }
  return out.sort();
}

/** Each node's place, rounded to the pixel, as one string to compare. */
const places = (bs: Box[]) =>
  bs
    .map((b) => `${b.id}@${Math.round(b.x0)},${Math.round(b.y0)},${Math.round(b.x1)},${Math.round(b.y1)}`)
    .sort()
    .join(" ");

async function openCopy(page: Page): Promise<string> {
  const dir = mkdtempSync(path.join(tmpdir(), "expand-room-"));
  for (const f of [MODEL, LAYOUT]) copyFileSync(path.join(REF, f), path.join(dir, f));
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(path.join(dir, MODEL));
  await prompt.press("Enter");
  await expect(canvasNode(page, "RESPONSE").first()).toBeVisible({ timeout: 60_000 });
  await closePalette(page);
  await fitGraph(page);
  return dir;
}

function watchForLoops(page: Page): string[] {
  const loops: string[] = [];
  page.on("pageerror", (e) => {
    if (/Maximum update depth|#185/.test(e.message)) loops.push(e.message);
  });
  return loops;
}

const body = (page: Page, name: string) => canvasNode(page, name).first().getByTestId("mechanism-node-body");
const ports = (page: Page, name: string) => canvasNode(page, name).first().locator('[data-testid="node-port-name"]');

async function expand(page: Page, name: string) {
  await body(page, name).dblclick();
  await expect(ports(page, name).first()).toBeVisible({ timeout: 10_000 });
}

async function fold(page: Page, name: string) {
  // On its name: the middle of an expanded node is its list of ports, and a
  // double-click on a port's name renames it.
  await canvasNode(page, name).first().getByTestId("node-name").dblclick();
  await expect(ports(page, name)).toHaveCount(0);
}

test.describe("Expanding a node makes room for it (#866)", { tag: "@ci" }, () => {
  test("each double circle expands without covering anything, and folding puts every node back", async ({ page }) => {
    test.setTimeout(180_000);
    const loops = watchForLoops(page);
    const dir = await openCopy(page);
    const savedLayout = readFileSync(path.join(dir, LAYOUT), "utf8");

    const circles = await page
      .locator('.react-flow__node:has([data-testid="mechanism-node-body"][data-node-shape="doublecircle"])')
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-id") ?? ""));
    expect(circles.length).toBeGreaterThanOrEqual(2);

    const before = await boxes(page);
    const already = overlapping(before);
    for (const id of circles) {
      const name = await page
        .locator(`.react-flow__node[data-id="${id}"] [data-testid="node-name"]`)
        .first()
        .innerText();
      await expand(page, name);
      // The room is drawn once the node has its expanded size.
      await expect.poll(async () => overlapping(await boxes(page)).filter((p) => !already.includes(p)), {
        message: `${name} expanded`,
        timeout: 10_000,
      }).toEqual([]);
      await shot(page, `expanded-${name}`);
      const open = (await boxes(page)).find((b) => b.id === id)!;
      const was = before.find((b) => b.id === id)!;
      expect(open.x1 - open.x0, `${name} grew`).toBeGreaterThan(was.x1 - was.x0 + 10);
      // It grew about its own centre.
      expect(Math.abs((open.x0 + open.x1) / 2 - (was.x0 + was.x1) / 2)).toBeLessThan(2);
      expect(Math.abs((open.y0 + open.y1) / 2 - (was.y0 + was.y1) / 2)).toBeLessThan(2);

      await fold(page, name);
      await expect.poll(async () => places(await boxes(page)), { message: `${name} folded`, timeout: 10_000 }).toBe(places(before));
    }
    expect(readFileSync(path.join(dir, LAYOUT), "utf8")).toBe(savedLayout);
    expect(loops).toEqual([]);
  });

  test("renaming a port in an expanded node doesn't loop, and folding still puts everything back", async ({ page }) => {
    test.setTimeout(180_000);
    const loops = watchForLoops(page);
    const crashed = page.getByText("Something went wrong");
    const dir = await openCopy(page);
    const savedLayout = readFileSync(path.join(dir, LAYOUT), "utf8");
    const before = await boxes(page);
    const already = overlapping(before);

    const NODE = "COLORS HIDDEN";
    await expand(page, NODE);
    const port = canvasNode(page, NODE).first().locator('[data-testid="node-port-name"][data-port-kind="input"]').first();
    const field = page.getByTestId("node-port-name-input");
    await port.dblclick();
    await expect(field).toBeVisible();
    // Each letter widens the node, and its room with it.
    await field.fill("");
    await field.pressSequentially("COLOR_FEATURES_IN");
    await expect(crashed).toHaveCount(0);
    await expect.poll(async () => overlapping(await boxes(page)).filter((p) => !already.includes(p))).toEqual([]);
    // Saved: the model reloads with the node still expanded.
    await field.press("Enter");
    await expect(field).toHaveCount(0);
    await expect(
      canvasNode(page, NODE).first().locator('[data-testid="node-port-name"]', { hasText: "COLOR_FEATURES_IN" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(crashed).toHaveCount(0);
    await expect.poll(async () => overlapping(await boxes(page)).filter((p) => !already.includes(p))).toEqual([]);

    await fold(page, NODE);
    await expect.poll(async () => places(await boxes(page)), { timeout: 10_000 }).toBe(places(before));
    expect(readFileSync(path.join(dir, LAYOUT), "utf8")).toBe(savedLayout);
    expect(loops).toEqual([]);
  });

  test("Rounded box draws an expanded circle as a narrower box, with all its text, covering nothing", async ({ page }) => {
    test.setTimeout(120_000);
    const loops = watchForLoops(page);
    await openCopy(page);
    const before = await boxes(page);
    const already = overlapping(before);
    const NODE = "RESPONSE";

    await expand(page, NODE);
    await expect.poll(async () => overlapping(await boxes(page)).filter((p) => !already.includes(p))).toEqual([]);
    const asShape = await body(page, NODE).evaluate((el) => (el as HTMLElement).offsetWidth);
    await expect(body(page, NODE)).toHaveAttribute("data-expanded-look", "shape");
    await fold(page, NODE);

    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-section-appearance").click();
    await page.getByTestId("setting-graph-expanded-look").selectOption("box");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-panel")).toHaveCount(0);

    await expand(page, NODE);
    await expect(body(page, NODE)).toHaveAttribute("data-expanded-look", "box");
    await expect.poll(async () => overlapping(await boxes(page)).filter((p) => !already.includes(p))).toEqual([]);
    await shot(page, `rounded-box-${NODE}`);
    const asBox = await body(page, NODE).evaluate((el) => (el as HTMLElement).offsetWidth);
    expect(asBox).toBeLessThan(asShape);
    // Every line of its text lies inside the box.
    const spill = await body(page, NODE).evaluate((el) => {
      const r = el.getBoundingClientRect();
      let worst = -Infinity;
      el.querySelectorAll('[data-testid="node-port-name"], [data-testid="node-name"]').forEach((t) => {
        const q = t.getBoundingClientRect();
        worst = Math.max(worst, r.left - q.left, q.right - r.right, r.top - q.top, q.bottom - r.bottom);
      });
      return worst;
    });
    expect(spill).toBeLessThanOrEqual(0);
    await expect.poll(async () => overlapping(await boxes(page)).filter((p) => !already.includes(p))).toEqual([]);
    await fold(page, NODE);
    await expect.poll(async () => places(await boxes(page)), { timeout: 10_000 }).toBe(places(before));
    expect(loops).toEqual([]);
  });
});
