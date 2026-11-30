/**
 * Line names never overlap each other or the nodes (#508, design principle 3).
 *
 * With Line names on, Botvinick's model (pairs of arrows running both ways
 * between close nodes, the case that crowded names most) shows every name
 * clear of every other name and every node, each on its own line. The names
 * are placed once the lines settle: not while a node is being dragged (the
 * names ride along on their lines), and afresh when it is let go. Opening the
 * same model again puts every name in the same place.
 *
 * Scheduling conditions' badges, when shown, are placed in the same pass.
 *
 * Every reference model and view is scored by e2e/nothing-hidden.spec.ts.
 */
import { mutatingTest as test, expect, closePalette, showSchedulingArrows } from "./test-base";
import type { Page } from "@playwright/test";
import { copyFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";
import { LINE_NAMES_MEASURE } from "../src/utils/lineNamePlacement";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REFERENCE = path.resolve(__dirname, "..", "..", "backend", "reference_models");
const NAME = "Botvinick_conflict_monitoring_model";

/** A copy of the model and its saved layout, so the drag below saves there, not in the repo. */
function scratchModel(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "line-names508-"));
  for (const ext of [".py", ".pnlview.json"]) copyFileSync(path.join(REFERENCE, NAME + ext), path.join(dir, NAME + ext));
  return path.join(dir, NAME + ".py");
}

async function open(page: Page, model: string, names?: number) {
  await page.goto("/");
  await closePalette(page);
  await page.getByRole("button", { name: /Open/ }).first().click();
  await page.getByRole("button", { name: "Open from path…" }).click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/model/load") && r.ok(), { timeout: 60000 }),
    prompt.press("Enter"),
  ]);
  await expect(page.getByTestId("graph-canvas").locator(".react-flow__node").first()).toBeVisible({ timeout: 60000 });
  await page.getByTestId("graph-view-options-button").click();
  const toggle = page.getByTestId("graph-view-option-line-names");
  if (!(await toggle.isChecked())) await toggle.check();
  await page.keyboard.press("Escape");
  if (names !== undefined) await expect(page.getByTestId("line-name")).toHaveCount(names, { timeout: 20000 });
  else await expect(page.getByTestId("line-name").first()).toBeVisible({ timeout: 20000 });
  await settled(page);
}

/** Each name's box and each node's, in flow units. */
async function boxes(page: Page) {
  return page.getByTestId("graph-canvas").evaluate((canvas) => {
    const vp = canvas.querySelector(".react-flow__viewport") as HTMLElement;
    const inv = new DOMMatrix(getComputedStyle(vp).transform).inverse();
    const origin = (canvas.querySelector(".react-flow") as HTMLElement).getBoundingClientRect();
    const flow = (el: Element) => {
      const r = el.getBoundingClientRect();
      const a = new DOMPoint(r.left - origin.left, r.top - origin.top).matrixTransform(inv);
      const b = new DOMPoint(r.right - origin.left, r.bottom - origin.top).matrixTransform(inv);
      return { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
    };
    return {
      names: [...canvas.querySelectorAll('[data-testid="line-name"], [data-testid="gsc-edge-badge"]')].map((el) => ({
        id: el.getAttribute("data-edge-id") ?? "",
        ...flow(el),
      })),
      nodes: [...canvas.querySelectorAll(".react-flow__node:not(.react-flow__node-compositionNode)")].map((el) => ({
        id: el.getAttribute("data-id") ?? "",
        ...flow(el),
      })),
    };
  });
}

/** Wait until the names stop moving. */
async function settled(page: Page) {
  let last = "";
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(250);
    const now = JSON.stringify((await boxes(page)).names.map((b) => [b.id, Math.round(b.x0), Math.round(b.y0)]));
    if (now === last) return;
    last = now;
  }
}

function overlaps(b: Awaited<ReturnType<typeof boxes>>): string[] {
  const hit = (a: { x0: number; y0: number; x1: number; y1: number }, c: typeof a) =>
    Math.min(a.x1, c.x1) - Math.max(a.x0, c.x0) > 1 && Math.min(a.y1, c.y1) - Math.max(a.y0, c.y0) > 1;
  const out: string[] = [];
  b.names.forEach((n, i) => {
    b.names.slice(i + 1).forEach((m) => hit(n, m) && out.push(`${n.id} / ${m.id}`));
    b.nodes.forEach((m) => hit(n, m) && out.push(`${n.id} covers ${m.id}`));
  });
  return out;
}

const passes = (page: Page) =>
  page.evaluate((name) => performance.getEntriesByName(name).length, LINE_NAMES_MEASURE);

test("line names stay clear of each other and the nodes, placed once the lines settle", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(3 * 60_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  const model = scratchModel();
  await open(page, model, 15);
  const first = await boxes(page);
  expect(overlaps(first)).toEqual([]);

  // Opening it again puts every name in the same place.
  await open(page, model, 15);
  const again = await boxes(page);
  const at = (b: typeof first) => Object.fromEntries(b.names.map((n) => [n.id, [Math.round(n.x0), Math.round(n.y0)]]));
  expect(at(again)).toEqual(at(first));

  // Drag a node, holding it: no placement runs until it is let go.
  const node = page.locator('.react-flow__node[data-id="WORD INPUT"]');
  const box = (await node.boundingBox())!;
  const before = await passes(page);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  for (let k = 1; k <= 8; k++) await page.mouse.move(box.x + box.width / 2 + k * 15, box.y + box.height / 2 - k * 5);
  await page.waitForTimeout(600);
  expect(await passes(page), "no placement while the node is held").toBe(before);
  await page.mouse.up();
  await expect.poll(() => passes(page), { timeout: 5000 }).toBeGreaterThan(before);
  await settled(page);
  expect(overlaps(await boxes(page))).toEqual([]);
});

test("scheduling conditions' badges are placed with the line names, clear of them and the nodes", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(2 * 60_000);
  await showSchedulingArrows(page);
  await page.setViewportSize({ width: 1600, height: 1000 });
  const demo = path.resolve(REFERENCE, "..", "demos", "scheduling_demo.py");
  await open(page, demo);
  await expect(page.getByTestId("gsc-edge-badge").first()).toBeVisible();
  const b = await boxes(page);
  expect(b.names.length).toBeGreaterThan(await page.getByTestId("line-name").count());
  expect(overlaps(b)).toEqual([]);
});

