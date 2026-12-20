/**
 * One text-size control in both panels (#897), and no PsyNeuLink version
 * line at the top of the Inspector (#896).
 *
 * The code editor and the Inspector draw the same box, − A +, and each
 * changes only its own panel's text: − and + step by 10%, the ends grey out,
 * the A goes back to 100%. With nothing selected, the Inspector's top row is
 * the control alone, with no "PsyNeuLink 0.x" beside it.
 */
import { readOnlyTest as test, expect, clickCanvasNode } from "./test-base";
import type { Locator, Page } from "@playwright/test";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const MODEL = path.resolve(here, "..", "..", "backend", "reference_models", "stroop_reference_basic.py");

const glyphs = (control: Locator) => control.locator("button").allTextContents();
const scale = async (control: Locator) => Number(await control.getAttribute("data-scale"));
const editorFontPx = (page: Page) =>
  page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('[data-testid="code-editor-pane"] .cm-editor')!).fontSize));

test("the editor and the Inspector share one text-size control, each sizing only its own panel", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(MODEL);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("tab-inspector").click();

  const editor = page.getByTestId("editor-text-size");
  const inspector = page.getByTestId("inspector-text-size");
  await expect(editor).toBeVisible();
  await expect(inspector).toBeVisible();

  // The same control in both: − A +, with a true minus, and no A- / A+ anywhere.
  expect(await glyphs(editor)).toEqual(["−", "A", "+"]);
  expect(await glyphs(inspector)).toEqual(["−", "A", "+"]);
  await expect(page.getByRole("button", { name: /^A[-+−]$/ })).toHaveCount(0);
  await expect(editor.getByTestId("editor-text-size-larger")).toHaveAttribute("aria-label", "Larger editor text");
  await expect(inspector.getByTestId("inspector-text-size-smaller")).toHaveAttribute("aria-label", "Smaller Inspect tab text");

  // #896: with nothing selected, the Inspector's top row has no PsyNeuLink version.
  const topRow = inspector.locator("xpath=../..");
  await expect(topRow).not.toContainText(/PsyNeuLink\s+\d/);

  // The editor's + changes the editor's text, not the Inspector's.
  expect(await scale(editor)).toBe(100);
  expect(await scale(inspector)).toBe(100);
  const before = await editorFontPx(page);
  await page.getByTestId("editor-text-size-larger").click();
  await expect(editor).toHaveAttribute("data-scale", "110");
  expect(await editorFontPx(page)).toBeGreaterThan(before);
  expect(await scale(inspector)).toBe(100);
  await expect(page.getByTestId("editor-text-size-reset")).toHaveAttribute("aria-label", "Editor text: 110%. Click for normal size");

  // The Inspector's + changes the Inspector, not the editor.
  const editorPx = await editorFontPx(page);
  await page.getByTestId("inspector-text-size-larger").click();
  await page.getByTestId("inspector-text-size-larger").click();
  await expect(inspector).toHaveAttribute("data-scale", "120");
  expect(await scale(editor)).toBe(110);
  expect(await editorFontPx(page)).toBe(editorPx);

  // The A goes back to 100%, for its own panel only.
  await page.getByTestId("inspector-text-size-reset").click();
  await expect(inspector).toHaveAttribute("data-scale", "100");
  expect(await scale(editor)).toBe(110);

  // − stops at 80%, where it greys out; + is still there.
  for (let i = 0; i < 3; i++) await page.getByTestId("editor-text-size-smaller").click();
  await expect(editor).toHaveAttribute("data-scale", "80");
  await expect(page.getByTestId("editor-text-size-smaller")).toBeDisabled();
  await expect(page.getByTestId("editor-text-size-larger")).toBeEnabled();
  await page.getByTestId("editor-text-size-reset").click();
  await expect(editor).toHaveAttribute("data-scale", "100");

  // A node's view shows the same control, in the same top-right spot.
  await clickCanvasNode(page, "word_input");
  await expect(inspector).toBeVisible();
  expect(await glyphs(inspector)).toEqual(["−", "A", "+"]);
});
