/**
 * Components panel: names, groups and the strip (#608 decisions 1, 2, 3, 4,
 * 9, 10, 11, 12 and 14; #628).
 *
 * - 3: PsyNeuLink class names by default; Names in the panel can show short
 *   names, cosmetically only. Search finds the same components, in the same
 *   order, either way; a result shows its group in grey; the tooltip always
 *   gives the class name; the placing hint gives the shown name and class.
 * - 4: PsyNeuLink's grouping: Mechanisms ▸ Processing (Objective inside) and
 *   Modulatory ▸ Control (Gating inside); Selection is a group with OneHot.
 * - 11: "Favorites" and "Recent"; "favourite" finds the starred ones too.
 * - 1, #628: tooltips only by default; Icon strip labels widens the strip to
 *   64 px with readable labels. No strip headings.
 * - 10: the panel's own tooltip, inside the window, on hover and on focus.
 * - 12: category tiles carry a corner chevron; shortcut tiles don't.
 * - 2: no ◧ in the graph toolbar.
 * - 9: a strip menu closes once something is picked up with the mouse.
 * - 14: the Layout menu row reads "Components panel (open)", ticked when open.
 */
import { readOnlyTest as test, expect } from "./test-base";
import { readFileSync, writeFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fixturePath } from "./fixtures";

type Page = import("@playwright/test").Page;

async function open(page: Page, opts: { start?: "strip" | "open"; extra?: Record<string, string> } = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(({ start, extra }) => {
    localStorage.setItem("psyneuview.components.start", start);
    for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
  }, { start: opts.start ?? "open", extra: opts.extra ?? {} });
  const dir = mkdtempSync(path.join(tmpdir(), "panel-names-"));
  const file = path.join(dir, "two_mech_projection.py");
  writeFileSync(file, readFileSync(fixturePath("two_mech_projection"), "utf8"));
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await prompt.press("Enter");
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("palette-sidebar")).toBeVisible();
}

const sidebar = (page: Page) => page.getByTestId("palette-sidebar");
const search = (page: Page, q: string) => page.getByPlaceholder("Search components…").fill(q);
const row = (page: Page, type: string) => page.locator(`[data-testid="palette-item"][data-type="${type}"]`).first();
const tooltip = (page: Page) => page.getByTestId("panel-tooltip");

/** The search's results, in order, as their classes. */
async function results(page: Page, q: string): Promise<string[]> {
  await search(page, q);
  await expect(sidebar(page).getByText(/^Results \(\d+\)$/i)).toBeVisible();
  return sidebar(page).locator('[data-testid="palette-item"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-type")!));
}

test.describe("Components panel: names, groups and the strip (#608)", { tag: "@ci" }, () => {
  test("decision 3: class names by default; short names are cosmetic only", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, { extra: { psyneuview_palette_expanded: JSON.stringify(["mechanisms", "mechanisms.processing", "mechanisms.processing.transfer"]) } });
    // (#696: the first TransferMechanism row is under Common; the base tag is in its group.)
    await expect(row(page, "TransferMechanism").getByTestId("palette-item-name")).toHaveText("TransferMechanism");
    await expect(sidebar(page).locator('[data-section="mechanisms.processing.transfer"] [data-type="TransferMechanism"]').getByTestId("palette-base-tag")).toHaveText("base");
    const queries = ["TransferMechanism", "Transfer", "integrator"];
    const full: string[][] = [];
    for (const q of queries) full.push(await results(page, q));
    expect(full[0]).toContain("TransferMechanism");
    expect(full[2]).toEqual(expect.arrayContaining(["IntegratorMechanism", "DDM", "SimpleIntegrator"]));
    // A result shows its group in grey.
    await search(page, "DDM");
    await expect(row(page, "DDM").getByTestId("palette-item-group")).toHaveText("Mechanisms ▸ Processing ▸ Integrator");

    // Short names: Settings ▸ Appearance ▸ Components panel ▸ Names in the panel.
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-section-appearance").click();
    await page.getByTestId("setting-components-names").selectOption("short");
    await page.keyboard.press("Escape");
    for (let i = 0; i < queries.length; i++) expect(await results(page, queries[i]), queries[i]).toEqual(full[i]);
    await search(page, "TransferMechanism");
    await expect(row(page, "TransferMechanism").getByTestId("palette-item-name")).toHaveText("Transfer");
    await expect(row(page, "RecurrentTransferMechanism").getByTestId("palette-item-name")).toHaveText("Recurrent Transfer");
    // The tooltip still gives the class name.
    await row(page, "TransferMechanism").hover();
    await expect(tooltip(page)).toHaveText(/^TransferMechanism — drag onto the graph/);
    // Picked up: the shown name, then the class.
    await row(page, "TransferMechanism").click();
    await expect(page.getByTestId("place-component-hint")).toContainText("Placing Transfer (TransferMechanism): click to add");
    await page.keyboard.press("Escape");
  });

  test("decision 4: PsyNeuLink's groups", async ({ page }) => {
    await open(page, {
      extra: {
        psyneuview_palette_expanded: JSON.stringify([
          "mechanisms", "mechanisms.processing", "mechanisms.modulatory", "mechanisms.modulatory.control",
          "functions", "functions.selection",
        ]),
      },
    });
    const group = (name: RegExp) => sidebar(page).getByRole("button", { name });
    // #695: small groups are headed sections in place; large ones fold.
    const heading = (name: string) => sidebar(page).getByTestId("palette-section-heading").getByText(name, { exact: true });
    await expect(group(/^Processing \(\d+\)$/)).toBeVisible();
    // (Functions has an Objective group of its own, further down.)
    await expect(heading("Objective").first()).toBeVisible();
    await expect(heading("Modulatory › Control")).toBeVisible();
    await expect(row(page, "GatingMechanism")).toBeVisible();
    await expect(sidebar(page).getByTestId("palette-section-heading").getByText(/^(Evaluation|Gating)$/)).toHaveCount(0);
    await expect(group(/^Evaluation \(/)).toHaveCount(0);
    await expect(group(/^Gating \(/)).toHaveCount(0);
    // Selection is a group, with OneHot inside, under its own heading.
    await expect(heading("Selection")).toBeVisible();
    await expect(row(page, "OneHot")).toBeVisible();
  });

  test("decision 11: Favorites and Recent; either spelling finds the Favorites", async ({ page }) => {
    await open(page, { extra: { psyneuview_palette_favorites: JSON.stringify(["DDM"]), psyneuview_palette_recents: JSON.stringify(["Linear"]) } });
    await expect(sidebar(page).getByText(/^\W*Favorites$/)).toBeVisible();
    await expect(sidebar(page).getByText(/^\W*Recent$/)).toBeVisible();
    await expect(sidebar(page).getByText(/Recently Used|Favourites/)).toHaveCount(0);
    for (const q of ["favorite", "favourite"]) expect(await results(page, q), q).toEqual(["DDM"]);
    await search(page, "TransferMechanism");
    const star = row(page, "TransferMechanism").getByTestId("palette-fav-star");
    await expect(star).toHaveAttribute("aria-label", "Add TransferMechanism to Favorites");
  });

  test("decisions 1, 10, 12: tooltips only by default, in the panel's own tooltip; chevrons on categories only", async ({ page }) => {
    await open(page, { start: "strip", extra: { "psyneuview.components.stripShortcuts": "true", psyneuview_palette_recents: JSON.stringify(["DDM"]) } });
    await expect(sidebar(page)).toHaveJSProperty("offsetWidth", 48);
    await expect(page.getByTestId("palette-category-label")).toHaveCount(0);
    await expect(page.getByTestId("palette-strip-heading-components")).toHaveCount(0);
    // No browser tooltips left on the panel's own controls (the edge tab is
    // the shared panel handle, as on the other panels).
    expect(await sidebar(page).locator('[data-testid^="palette-category"][title], [data-testid="palette-item"][title], [data-testid="palette-fav-star"][title]').count()).toBe(0);
    // Hover: the panel's tooltip, inside the window.
    const mech = page.locator('[data-testid="palette-category"][data-category="mechanisms"]');
    await mech.hover();
    await expect(tooltip(page)).toHaveText("Mechanisms: choose one to add");
    const box = (await tooltip(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(1440);
    expect(box.y + box.height).toBeLessThanOrEqual(900);
    await expect(mech).toHaveAttribute("aria-describedby", "pnv-panel-tooltip");
    // Keyboard focus shows it too.
    await page.mouse.move(700, 450);
    await expect(tooltip(page)).toHaveCount(0);
    await page.locator('[data-testid="palette-category"][data-category="projections"]').focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(tooltip(page)).toHaveText("Projections: choose one to add");
    // Decision 12: every category has the chevron; a shortcut tile doesn't.
    await expect(page.getByTestId("palette-category").locator('[data-testid="palette-category-mark"]')).toHaveCount(4);
    const shortcut = page.locator('[data-testid="palette-item"][data-shortcut]').first();
    await expect(shortcut).toBeVisible();
    await expect(shortcut.locator('[data-testid="palette-category-mark"]')).toHaveCount(0);
  });

  test("decision 1: Icon strip labels on: a 64 px strip with readable labels", async ({ page }) => {
    await open(page, { start: "strip", extra: { "psyneuview.components.stripLabels": "true" } });
    await expect(sidebar(page)).toHaveJSProperty("offsetWidth", 64);
    const labels = page.getByTestId("palette-category-label");
    // The full words (a soft hyphen marks where one may wrap).
    expect(await labels.evaluateAll((els) => els.map((e) => (e.textContent ?? "").replace(/\u00AD/g, "")))).toEqual(
      ["Mechanisms", "Projections", "Compositions", "Functions"],
    );
    // Never cut off: each fits inside its tile.
    for (const fits of await labels.evaluateAll((els) => els.map((e) => e.scrollWidth <= e.clientWidth + 0.5))) expect(fits).toBe(true);
    for (const px of await labels.evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).fontSize)))) {
      expect(px).toBeGreaterThanOrEqual(10);
    }
    // Nothing overlaps: the graph starts where the strip ends.
    const s = (await sidebar(page).boundingBox())!;
    const g = (await page.getByTestId("graph-canvas-viewport").boundingBox())!;
    expect(g.x).toBeGreaterThanOrEqual(s.x + s.width - 0.5);
  });

  test("decision 1: the old strip headings turn into labels", async ({ page }) => {
    await open(page, { start: "strip", extra: { "psyneuview.components.stripHeadings": "true" } });
    await expect(page.getByTestId("palette-category-label")).toHaveCount(4);
  });

  test("decision 9: a strip menu closes once something is picked up with the mouse", async ({ page }) => {
    await open(page, { start: "strip" });
    await page.locator('[data-testid="palette-category"][data-category="compositions"]').click();
    const menu = page.getByTestId("palette-compact-flyout");
    await expect(menu).toBeVisible();
    await menu.locator('[data-testid="palette-item"][data-type="Composition"]').first().click();
    await expect(menu).toHaveCount(0);
    await expect(page.getByTestId("place-component-hint")).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("decisions 2 and 14: no ◧; the Layout menu row reads Components panel (open)", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("palette-toggle")).toHaveCount(0);
    await expect(page.getByText(/^[◧◨]$/)).toHaveCount(0);
    await page.getByTestId("layout-menu-button").click();
    const rowEl = page.getByTestId("layout-menu-panel-palette");
    await expect(rowEl).toContainText("Components panel (open)");
    await expect(rowEl).toContainText("✓");
    await rowEl.click();
    await expect(page.getByTestId("palette-strip-expand")).toBeVisible();
    // Folded: the strip is still there, but the row isn't ticked.
    if (!(await rowEl.isVisible())) await page.getByTestId("layout-menu-button").click();
    await expect(rowEl).toContainText("Components panel (open)");
    await expect(rowEl).not.toContainText("✓");
  });
});
