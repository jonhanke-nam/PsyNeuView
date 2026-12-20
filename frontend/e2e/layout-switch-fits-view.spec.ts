/**
 * Switching between Automatic and Custom, and Custom ▾ ▸ Rearrange from the
 * automatic style… (Reset Custom Layout until #607), fit the view to the
 * result (#895).
 *
 * The horse race is opened with a Custom layout far from where Auto puts it:
 * the saved positions sit tens of thousands of pixels away. Switching to Auto
 * moved every node near the origin but left the view on the old spot, so the
 * graph landed off-screen ("4 nodes off-screen · Fit"). Now each switch, and
 * Rearrange, frames the new layout: every node is in view and the
 * off-screen badge is gone. The layout style is the default, Standard,
 * as in the report.
 */
import { mutatingTest as test, expect, closePalette, answeringOk } from "./test-base";
import type { Page } from "@playwright/test";
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REFERENCE = path.resolve(__dirname, "..", "..", "backend", "reference_models");
const NAME = "Cohen_Huston1994_horse_race";
const FAR = { x: 40_000, y: 30_000 };

/** A copy of the horse race whose saved Custom layout is far from Auto's. */
function farCustomCopy(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "layout-switch-fit-"));
  copyFileSync(path.join(REFERENCE, `${NAME}.py`), path.join(dir, `${NAME}.py`));
  const layout = JSON.parse(readFileSync(path.join(REFERENCE, `${NAME}.pnlview.json`), "utf8"));
  const positions: Record<string, { x: number; y: number }> = {};
  for (const [name, p] of Object.entries(layout.positions as Record<string, { x: number; y: number }>)) {
    positions[name] = { x: p.x + FAR.x, y: p.y + FAR.y };
  }
  writeFileSync(path.join(dir, `${NAME}.pnlview.json`), JSON.stringify({ ...layout, positions }, null, 2));
  return path.join(dir, `${NAME}.py`);
}

const canvas = (page: Page) => page.getByTestId("graph-canvas");
const mode = (page: Page) => page.getByTestId("layout-switch");

/** How many nodes are wholly inside the canvas, and how many there are. */
function nodesInView(page: Page): Promise<{ inside: number; total: number }> {
  return page.evaluate(() => {
    const pane = document.querySelector('[data-testid="graph-canvas"] .react-flow')!.getBoundingClientRect();
    const nodes = Array.from(document.querySelectorAll('[data-testid="graph-canvas"] .react-flow__node'));
    const inside = nodes.filter((el) => {
      const r = el.getBoundingClientRect();
      return r.left >= pane.left - 1 && r.right <= pane.right + 1 && r.top >= pane.top - 1 && r.bottom <= pane.bottom + 1;
    }).length;
    return { inside, total: nodes.length };
  });
}

/** Where the first node is drawn on screen, to tell that the layout changed. */
function firstNodeData(page: Page): Promise<string> {
  return canvas(page).locator(".react-flow__node").first().evaluate((el) => (el as HTMLElement).style.transform);
}

/** Every node in view and no off-screen badge, and still so once late layouts have landed. */
async function expectWholeGraphInView(page: Page, when: string) {
  const all = async () => {
    const v = await nodesInView(page);
    return v.total > 0 && v.inside === v.total;
  };
  await expect.poll(all, { message: `${when}: every node in view`, timeout: 20_000 }).toBe(true);
  // A show_graph layout can land after the switch (#501): it fits too.
  await page.waitForTimeout(2500);
  const after = await nodesInView(page);
  expect(after.inside, `${when}: every node still in view`).toBe(after.total);
  await expect(page.getByTestId("offscreen-nodes-indicator"), `${when}: no off-screen badge`).toHaveCount(0);
}

test("switching Automatic/Custom and Rearrange fit the view (#895, #607)", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await closePalette(page);
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(farCustomCopy());
  await prompt.press("Enter");
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
  await expect(canvas(page).locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  // It opens in its saved Custom layout, fitted.
  await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-mode", "custom");
  await expectWholeGraphInView(page, "opened in Custom");
  const custom = await firstNodeData(page);

  // Custom → Auto: the graph moves near the origin, and the view follows it.
  await page.getByTestId("layout-switch-automatic").click();
  await expect(mode(page)).toHaveAttribute("data-mode", "auto");
  await expect.poll(() => firstNodeData(page), { timeout: 30_000 }).not.toBe(custom);
  await expectWholeGraphInView(page, "Custom → Auto");
  const auto = await firstNodeData(page);

  // Auto → Custom: back to the saved positions far away, and the view goes there.
  await page.getByTestId("layout-switch-custom").click();
  await expect(mode(page)).toHaveAttribute("data-mode", "custom");
  await expect.poll(() => firstNodeData(page), { timeout: 30_000 }).not.toBe(auto);
  await expectWholeGraphInView(page, "Auto → Custom");

  // Rearrange lays it out near the origin again, after asking, and the view follows.
  const backInCustom = await firstNodeData(page);
  await page.getByTestId("layout-custom-menu-button").click();
  await answeringOk(page, () => page.getByTestId("layout-reset").click());
  await expect(mode(page)).toHaveAttribute("data-mode", "custom");
  await expect.poll(() => firstNodeData(page), { timeout: 30_000 }).not.toBe(backInCustom);
  await expectWholeGraphInView(page, "Rearrange");
});
