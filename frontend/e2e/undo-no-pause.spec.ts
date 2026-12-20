/**
 * No pause in History after Undo or Redo (#922).
 *
 * History used to stop recording for 2 s after every Undo or Redo, to skip
 * the step its own rebuild records a moment later. A drag made in that time
 * was never a step, so ⌘Z couldn't undo it. Now the rebuild knows it was the
 * Undo's and records nothing, and recording is back as soon as the step is in
 * place: a drag straight after ⌘Z is undone by the next ⌘Z.
 */
import type { Page } from "@playwright/test";
import { readFileSync, writeFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { mutatingTest as test, expect, canvasNode, closePalette, fitGraph, layoutSwitchFrom } from "./test-base";
import { modLabel } from "./hostPlatform";

const NODE = "color_hidden";

/** A node's place on the graph (flow coordinates, not the screen's). */
function placeOf(page: Page, name: string) {
  return canvasNode(page, name).first().evaluate((el) => {
    const m = /translate\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px\s*\)/.exec((el as HTMLElement).style.transform);
    return m ? { x: Math.round(Number(m[1])), y: Math.round(Number(m[2])) } : null;
  });
}

const saved = (page: Page) =>
  page.waitForResponse((r) => r.url().includes("/api/model/save-layout"), { timeout: 15_000 });

/**
 * Drag a node by its middle, as it is on screen now (no fit first: that
 * takes time), as library-drag-undo.spec.ts does. Returns when the mouse is
 * up, and the promise of the layout being written.
 */
async function drag(page: Page, name: string, dx: number, dy: number) {
  const box = (await canvasNode(page, name).first().boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  const done = saved(page);
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
  return { written: done };
}

test("a node dragged straight after ⌘Z is undone by the next ⌘Z (#922)", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(120_000);
  const dir = mkdtempSync(path.join(tmpdir(), "undo-no-pause-922-"));
  const file = path.join(dir, "stroop_basic.py");
  writeFileSync(file, readFileSync(path.resolve(import.meta.dirname, "../../backend/demos/stroop_basic.py"), "utf8"));

  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await prompt.press("Enter");
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
  await expect(canvasNode(page, NODE).first()).toBeVisible({ timeout: 60_000 });
  await closePalette(page);
  await page.waitForTimeout(2500); // the opening fit and layout settle
  // Moves are made in a Custom layout (#607); the switch is a step of its own.
  await layoutSwitchFrom(page, "auto").click();
  await expect(page.locator('[data-testid="layout-switch"][data-mode="custom"]')).toBeVisible();
  await fitGraph(page);

  const undoTip = `Undo: Moved node ${NODE} (${modLabel("z")})`;
  const start = (await placeOf(page, NODE))!;

  // A first move, then ⌘Z.
  expect((await (await drag(page, NODE, 0, -60)).written).ok()).toBe(true);
  await expect.poll(() => placeOf(page, NODE)).not.toEqual(start);
  await expect(page.getByTestId("undo-button")).toHaveAttribute("data-tip", undoTip);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => placeOf(page, NODE), { timeout: 10_000, intervals: [50] }).toEqual(start);

  // Straight away, well inside the old 2 s pause: drag it somewhere else.
  const undoneAt = Date.now();
  const { written } = await drag(page, NODE, 140, 0);
  expect(Date.now() - undoneAt, "the drag came inside the old pause").toBeLessThan(2000);
  expect((await written).ok()).toBe(true);
  const moved = (await placeOf(page, NODE))!;
  expect(moved, "the second drag moved it").not.toEqual(start);

  // It is a step: the Undo button names it, and ⌘Z puts the node back.
  await expect(page.getByTestId("undo-button")).toHaveAttribute("data-tip", undoTip);
  await page.waitForTimeout(2500); // past where the old pause would have ended
  await expect(page.getByTestId("undo-button")).toHaveAttribute("data-tip", undoTip);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => placeOf(page, NODE), { timeout: 10_000 }).toEqual(start);
});
