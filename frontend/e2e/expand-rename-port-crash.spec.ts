/**
 * Expanding a circle node, and renaming a port in it, doesn't crash the app
 * (#862).
 *
 * A user opened Cohen & Huston's horse race where it could be edited,
 * expanded COLORS HIDDEN (a double circle) and double-clicked its input
 * port's name to rename it. The app fell to "Something went wrong" with React
 * error #185 (maximum update depth exceeded).
 *
 * The cause: a circle is sized to its text, and the text's box is measured
 * in whole pixels. With lines of a fractional height (some fonts, some
 * browsers) the measurement is a pixel more or less depending on where the
 * node centres the text, which depends on the node's size; the size and the
 * measurement could flip each other forever. The test's own browser draws
 * whole-pixel lines, so the test gives the node's text fractional line
 * heights, several of them, as the user's machine did.
 */
import { readOnlyTest as test, expect, closePalette, fitGraph, canvasNode } from "./test-base";
import { copyFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const REF = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "backend", "reference_models");
const NODE = "COLORS HIDDEN";
const LINE_HEIGHTS = ["11.1", "11.3", "11.5", "11.7", "11.9", "12.3", "12.6"];

test.describe("Expand and rename in a circle node without a crash (#862)", { tag: "@ci" }, () => {
  test("COLORS HIDDEN expands, takes a new port name and folds again, at fractional line heights", async ({ page }) => {
    test.setTimeout(240_000);
    const loops: string[] = [];
    page.on("pageerror", (e) => { if (/Maximum update depth|#185/.test(e.message)) loops.push(e.message); });
    const crashed = page.getByText("Something went wrong");

    // An editable copy of the reference model (with its saved layout).
    const dir = mkdtempSync(path.join(tmpdir(), "expand-rename-"));
    for (const f of ["Cohen_Huston1994_horse_race.py", "Cohen_Huston1994_horse_race.pnlview.json"]) {
      copyFileSync(path.join(REF, f), path.join(dir, f));
    }
    await page.goto("/");
    await page.getByTestId("open-menu").click();
    await page.getByTestId("open-menu-open-from-path").click();
    const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
    await prompt.fill(path.join(dir, "Cohen_Huston1994_horse_race.py"));
    await prompt.press("Enter");
    await expect(canvasNode(page, NODE).first()).toBeVisible({ timeout: 60_000 });
    await closePalette(page);
    await fitGraph(page);

    const body = canvasNode(page, NODE).first().getByTestId("mechanism-node-body");
    const port = canvasNode(page, NODE).first().locator('[data-testid="node-port-name"][data-port-kind="input"]').first();
    const field = page.getByTestId("node-port-name-input");
    const lines = await page.addStyleTag({ content: "/* #862 */" });

    for (const lh of LINE_HEIGHTS) {
      await lines.evaluate((el, lh) => {
        el.textContent = `[data-testid="mechanism-node-body"] div { line-height: ${lh}px !important; }`;
      }, lh);

      // Expand it with a double-click, as the user did.
      await body.dblclick();
      await expect(port, `expanded at line height ${lh}`).toBeVisible({ timeout: 10_000 });
      await expect(crashed).toHaveCount(0);

      // Double-click the input port's name: the field opens in place.
      await port.dblclick();
      await expect(field).toBeVisible();
      await expect(field).toHaveValue("InputPort-0");
      // Each letter widens the field, and the node with it.
      await field.fill("");
      await field.pressSequentially("COLOR_FEATURES");
      await expect(crashed).toHaveCount(0);
      await field.press("Escape");
      await expect(field).toHaveCount(0);

      // Fold it again.
      await body.dblclick();
      await expect(port).toHaveCount(0);
      await expect(crashed).toHaveCount(0);
    }
    expect(loops).toEqual([]);
  });
});
