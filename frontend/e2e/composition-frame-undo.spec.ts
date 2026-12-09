/**
 * Undo after a composition frame button (#194): Enter, Inset and Collapse.
 *
 * Each press rebuilds the graph in another view and records a History step.
 * Undoing that step has to put the view back as well as the nodes: before,
 * the earlier nodes came back under the later settings, so the breadcrumb,
 * the view menu and the frame buttons said one thing and the canvas another,
 * and after Enter-then-leave there was no breadcrumb and no frame to leave by.
 *
 * The step is named for the button and the composition (#204): the Undo and
 * Redo tooltips say "Entered EM", "Left EM", "Collapsed EM", "Expanded EM",
 * "Inset EM" or "Un-inset EM", where they said "Model updated".
 *
 * Tried on the EGO model's EM composition, as the frame buttons' own tests are.
 */
import { mutatingTest as test, expect, closePalette } from "./test-base";
import { modLabel, modShiftLabel } from "./hostPlatform";
import type { Page } from "@playwright/test";
import { copyFileSync, mkdtempSync, readFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REFERENCE = path.resolve(__dirname, "..", "..", "backend", "reference_models");
const EGO_NAME = "Giallanza2024_ego_study2";

/**
 * A private copy of the EGO model, with its layout files (#226). Undo writes
 * the layout file, so a test run on the bundled model rewrote it in the repo.
 */
function egoCopy(): { model: string; layout: string } {
  const dir = mkdtempSync(path.join(tmpdir(), "frame-undo-"));
  for (const ext of [".py", ".pnlview.json", ".psyneuview.json"]) {
    copyFileSync(path.join(REFERENCE, EGO_NAME + ext), path.join(dir, EGO_NAME + ext));
  }
  return { model: path.join(dir, `${EGO_NAME}.py`), layout: path.join(dir, `${EGO_NAME}.pnlview.json`) };
}
const readLayout = (file: string) => JSON.parse(readFileSync(file, "utf8"));

const loaded = (page: Page) =>
  page.waitForResponse((r) => r.url().includes("/api/model/load"), { timeout: 60_000 });

async function openFromPath(page: Page, file: string) {
  await page.goto("/");
  await closePalette(page);
  await page.getByRole("button", { name: /Open/ }).first().click();
  await page.getByRole("button", { name: "Open from path…" }).click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await Promise.all([loaded(page), prompt.press("Enter")]);
  await expect(page.getByTestId("graph-canvas").locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
}

/** The view menu: Nested (all compositions), the compositions, PyTorch. */
const viewMenu = (page: Page) =>
  page.locator("select").filter({ has: page.locator("option", { hasText: "Nested (all compositions)" }) }).first();

/** Press a frame button by its aria-label and wait for the rebuild it starts. */
async function press(page: Page, name: RegExp) {
  const button = page.getByTestId("graph-canvas").getByRole("button", { name }).first();
  await expect(button).toBeVisible({ timeout: 15_000 });
  await Promise.all([loaded(page), button.click()]);
}

/** Undo or redo one step; the step's view is rebuilt from the file. */
async function step(page: Page, which: "undo" | "redo") {
  const button = page.getByTestId(`${which}-button`);
  await expect(button).toBeEnabled();
  await Promise.all([loaded(page), button.click()]);
}

/** The Undo and Redo tooltips name the step they would take (#204). */
async function expectTooltips(page: Page, undo: string | null, redo: string | null) {
  await expect(page.getByTestId("undo-button")).toHaveAttribute("data-tip", undo ? `Undo: ${undo} (${modLabel("z")})` : "Nothing to undo");
  await expect(page.getByTestId("redo-button")).toHaveAttribute("data-tip", redo ? `Redo: ${redo} (${modShiftLabel("z")})` : "Nothing to redo");
}

const frame = (page: Page, label: string) =>
  page.getByTestId("graph-canvas").locator(`.react-flow__node-compositionNode[data-id="${label}"], .react-flow__node-compositionNode[data-id="cluster::${label}"]`);
const canvasText = (page: Page, text: string) => page.getByTestId("graph-canvas").getByText(text, { exact: true });
const crumb = (page: Page) => page.getByRole("button", { name: /Full model/ });
const frameButton = (page: Page, name: RegExp) => page.getByTestId("graph-canvas").getByRole("button", { name });

test.describe("undo after a composition frame button (#194)", { tag: "@ci" }, () => {
  test("Enter, then Undo: the flattened view again, with EM's frame; Redo enters again", async ({ page }) => {
    await openFromPath(page, egoCopy().model);
    await expect(frame(page, "EM")).toBeVisible();
    await press(page, /^Enter composition EM$/);
    await expect(crumb(page)).toBeVisible({ timeout: 15_000 });
    await expect(canvasText(page, "PREDICTION")).toHaveCount(0);
    await expectTooltips(page, "Entered EM", null);

    // Undo: out of EM, back in the flattened view, with the frame and its
    // buttons, and no breadcrumb. Before, the breadcrumb stayed and the view
    // menu still said EM.
    await step(page, "undo");
    await expect(canvasText(page, "PREDICTION")).toBeVisible({ timeout: 15_000 });
    await expect(frame(page, "EM")).toBeVisible();
    await expect(frameButton(page, /^Enter composition EM$/)).toBeVisible();
    await expect(crumb(page)).toHaveCount(0);
    await expect(viewMenu(page)).toHaveValue("__flat__");
    // The open is the only step before it, so there is nothing to undo.
    await expectTooltips(page, null, "Entered EM");

    // Redo: inside EM again, breadcrumb and all.
    await step(page, "redo");
    await expect(canvasText(page, "COMBINED SCORES")).toBeVisible({ timeout: 15_000 });
    await expect(canvasText(page, "PREDICTION")).toHaveCount(0);
    await expect(crumb(page)).toBeVisible();
    await expect(viewMenu(page).locator("option:checked")).toContainText("EM");
    await expectTooltips(page, "Entered EM", null);

    // Leave by the breadcrumb, then undo that: inside EM, with the breadcrumb
    // to leave by. This was the canvas with no way out.
    await Promise.all([loaded(page), crumb(page).click()]);
    await expect(canvasText(page, "PREDICTION")).toBeVisible({ timeout: 15_000 });
    await expectTooltips(page, "Left EM", null);
    await step(page, "undo");
    await expect(canvasText(page, "COMBINED SCORES")).toBeVisible({ timeout: 15_000 });
    await expect(canvasText(page, "PREDICTION")).toHaveCount(0);
    await expect(crumb(page)).toBeVisible();
    await expectTooltips(page, "Entered EM", "Left EM");
    // And it still leads back to the flattened view it was entered from.
    await Promise.all([loaded(page), crumb(page).click()]);
    await expect(frame(page, "EM")).toBeVisible({ timeout: 15_000 });
    await expect(viewMenu(page)).toHaveValue("__flat__");
  });

  test("Collapse, then Undo: EM open in the flattened view again; Redo folds it", async ({ page }) => {
    const ego = egoCopy();
    // The nested view's saved layout, before anything is done in this view.
    const nestedBefore = readLayout(ego.layout).positions;
    expect(Object.keys(nestedBefore)).toContain("EM");
    await openFromPath(page, ego.model);
    await expect(canvasText(page, "COMBINED SCORES")).toBeVisible();
    await press(page, /^Collapse composition EM$/);
    const folded = page.getByTestId("graph-canvas").locator('.react-flow__node-mechanismNode[data-id="EM"]');
    await expect(folded).toBeVisible({ timeout: 15_000 });
    await expect(viewMenu(page)).not.toHaveValue("__flat__");
    await expectTooltips(page, "Collapsed EM", null);

    // Undo: the flattened view, EM open with its buttons. Before, the nodes
    // came back but the view menu said nested and EM stayed marked folded,
    // so the next rebuild folded it by surprise.
    await step(page, "undo");
    await expect(canvasText(page, "COMBINED SCORES")).toBeVisible({ timeout: 15_000 });
    await expect(folded).toHaveCount(0);
    await expect(frame(page, "EM")).toBeVisible();
    await expect(frameButton(page, /^Collapse composition EM$/)).toBeVisible();
    await expect(viewMenu(page)).toHaveValue("__flat__");
    await expectTooltips(page, null, "Collapsed EM");

    // The Undo saved the flattened view's positions under its own key, and
    // left the nested view's saved layout as it was (#226). Before, they went
    // under the nested view's key, frames and all. The save is made before
    // the rebuild `step` waits for, so the file is written by now.
    const after = readLayout(ego.layout);
    expect(after.positions).toEqual(nestedBefore);
    expect(Object.keys(after.flatPositions ?? {})).toContain("prediction_layer");
    expect(Object.keys(after.flatPositions).some((k) => k.startsWith("cluster::"))).toBe(false);

    await step(page, "redo");
    await expect(folded).toBeVisible({ timeout: 15_000 });
    await expect(canvasText(page, "COMBINED SCORES")).toHaveCount(0);
    await expect(viewMenu(page)).not.toHaveValue("__flat__");
    await expectTooltips(page, "Collapsed EM", null);
  });

  test("Inset, then Undo: EM nested and open again; Redo insets it", async ({ page }) => {
    await openFromPath(page, egoCopy().model);
    // Inset belongs to the nested view, where EM opens folded (#395).
    const menu = viewMenu(page);
    const nested = await menu.locator("option").filter({ hasText: /^EGO$/ }).first().getAttribute("value");
    await Promise.all([loaded(page), menu.selectOption(nested!)]);
    await press(page, /^Expand composition EM$/);
    const inset = frameButton(page, /^Inset composition EM$/);
    await expect(inset).toHaveAttribute("aria-pressed", "false", { timeout: 15_000 });
    await expectTooltips(page, "Expanded EM", null);
    const border = () => frame(page, "EM").locator("> div").first().evaluate((el) => getComputedStyle(el).borderTopStyle);

    await press(page, /^Inset composition EM$/);
    await expect(inset).toHaveAttribute("aria-pressed", "true", { timeout: 15_000 });
    expect(await border()).toBe("solid");
    // A step of its own (#194), under its own name (#204).
    await expectTooltips(page, "Inset EM", null);

    // Undo: EM open and nested, not inset. Before, the inset press was not a
    // step at all (same code, same node count), so Undo went back to EM
    // folded while the settings still said open and inset.
    await step(page, "undo");
    await expect(inset).toHaveAttribute("aria-pressed", "false", { timeout: 15_000 });
    await expect(frame(page, "EM")).toBeVisible();
    await expect(canvasText(page, "COMBINED SCORES")).toBeVisible();
    expect(await border()).toBe("dashed");
    await expectTooltips(page, "Expanded EM", "Inset EM");

    await step(page, "redo");
    await expect(inset).toHaveAttribute("aria-pressed", "true", { timeout: 15_000 });
    expect(await border()).toBe("solid");
    await expectTooltips(page, "Inset EM", null);

    // Pressed again, EM is shown nested as before; the step says so.
    await press(page, /^Inset composition EM$/);
    await expect(inset).toHaveAttribute("aria-pressed", "false", { timeout: 15_000 });
    expect(await border()).toBe("dashed");
    await expectTooltips(page, "Un-inset EM", null);
  });
});
