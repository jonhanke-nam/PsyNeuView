/**
 * #976: a Library layout can hold the inline view's positions
 * (`flatPositions`, #719) as well as the nested view's. A model given one
 * opens on it in the inline view (nested compositions drawn open, the default
 * for nested models): Custom, every node where the layout puts it. The
 * nested view keeps its own positions. A view with nothing saved still opens
 * in Automatic (#47, layout-mode-per-view.spec.ts).
 *
 * A fixture stands in for the shipped file: the layout a shipped Library
 * layout gives a model with none of its own is the shipped file, whole
 * (backend/tests/test_library_layout.py), so it is written beside the model.
 */
import type { Page } from "@playwright/test";
import { readOnlyTest as test, expect, canvasNode, layoutSwitchFrom } from "./test-base";
import { fixturePath } from "./fixtures";
import { mkdtempSync, copyFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";

function viewSelect(page: Page) {
  return page
    .locator("select")
    .filter({ has: page.locator("option", { hasText: "Nested (all compositions)" }) })
    .first();
}

/** Where `b` is from `a` on the graph (flow coordinates). */
function offset(page: Page, a: string, b: string) {
  const at = (name: string) =>
    canvasNode(page, name).first().evaluate((el) => {
      const m = /translate\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px\s*\)/.exec((el as HTMLElement).style.transform);
      return m ? { x: Math.round(Number(m[1])), y: Math.round(Number(m[2])) } : null;
    });
  return async () => {
    const [p, q] = [await at(a), await at(b)];
    return p && q ? { dx: q.x - p.x, dy: q.y - p.y } : null;
  };
}

test("a Library layout with inline-view positions opens in Custom in the inline view (#976)", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(120000);
  const dir = mkdtempSync(path.join(tmpdir(), "lib976-"));
  const model = path.join(dir, "nested_minimal.py");
  copyFileSync(fixturePath("nested_minimal"), model);
  // As a shipped Library layout would be, with both views (and EGO's show_graph Automatic).
  writeFileSync(
    path.join(dir, "nested_minimal.pnlview.json"),
    JSON.stringify({
      version: 1,
      automaticBuiltIn: "showgraph",
      positions: { outer_in: { x: 0, y: 0 }, inner_comp: { x: 0, y: -300 }, outer_out: { x: 0, y: -600 } },
      flatPositions: { outer_in: { x: 0, y: 0 }, outer_out: { x: 900, y: -700 } },
    }),
  );

  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await prompt.press("Enter");
  const canvas = page.getByTestId("graph-canvas");
  // Opens inline (#48), where the layout has positions: Custom, on them.
  await expect(canvas.getByText("inner_a", { exact: true })).toBeVisible({ timeout: 30000 });
  await expect(layoutSwitchFrom(page, "custom"), "the inline view's Library layout should open in Custom").toBeVisible({ timeout: 15000 });
  await expect.poll(offset(page, "outer_in", "outer_out"), { timeout: 15000 }).toEqual({ dx: 900, dy: -700 });

  // The nested view keeps its own positions.
  await viewSelect(page).selectOption("nested_minimal");
  await expect(canvas.getByText("inner_comp").first()).toBeVisible({ timeout: 15000 });
  await expect(layoutSwitchFrom(page, "custom")).toBeVisible({ timeout: 15000 });
  await expect.poll(offset(page, "outer_in", "outer_out"), { timeout: 15000 }).toEqual({ dx: 0, dy: -600 });
});
