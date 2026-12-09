/**
 * Components icon strip: each category opens a folding tree (#706).
 *
 * - A strip category icon opens the open panel's own tree, rooted at that
 *   category: the category's name heads the menu (no breadcrumb), and only
 *   that category's groups are in it.
 * - Groups fold and unfold in place; the fold state is remembered.
 * - Picking a component works, and closes the menu.
 * - The keyboard folds (Left), unfolds (Right), moves (Up, Down) and picks (Enter).
 * - The strip's tree and the open panel's tree show the same structure.
 */
import { readOnlyTest as test, expect } from "./test-base";
import { readFileSync, writeFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fixturePath } from "./fixtures";

type Page = import("@playwright/test").Page;
type Locator = import("@playwright/test").Locator;

async function open(page: Page, start: "strip" | "open") {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript((start) => localStorage.setItem("psyneuview.components.start", start), start);
  const dir = mkdtempSync(path.join(tmpdir(), "strip-tree-"));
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

const focused = (page: Page) => page.locator(":focus");
const category = (page: Page, id: string) =>
  page.getByTestId("palette-sidebar").locator(`[data-testid="palette-category"][data-category="${id}"]`);

/** Unfold every folded group under root, until none is left. */
async function unfoldAll(root: Locator) {
  for (let i = 0; i < 60; i++) {
    const folded = root.locator('[data-testid="palette-tree-group"][aria-expanded="false"]');
    if ((await folded.count()) === 0) return;
    await folded.first().click();
  }
  throw new Error("groups kept folding");
}

/** The tree's shape: its sections, groups and components, in order. */
const shape = (root: Locator) =>
  root.evaluate((r) =>
    Array.from(r.querySelectorAll('[data-testid="palette-section"], [data-testid="palette-tree-group"], [data-testid="palette-item"]'))
      .map((e) =>
        e.getAttribute("data-testid") === "palette-section" ? `section ${e.getAttribute("data-section")}`
        : e.getAttribute("data-testid") === "palette-tree-group" ? `group ${e.getAttribute("data-node-id")}`
        : `item ${e.getAttribute("data-type")}`),
  );

test.describe("Components strip: a folding tree per category (#706)", { tag: "@ci" }, () => {
  test("the Mechanisms icon opens a tree rooted at Mechanisms; groups fold in place; picking works", async ({ page }) => {
    await open(page, "strip");
    await category(page, "mechanisms").click();
    const menu = page.getByTestId("palette-compact-flyout");
    // Rooted at Mechanisms: its name heads the menu, and there is no breadcrumb.
    await expect(menu.getByTestId("palette-flyout-title")).toHaveText("Mechanisms");
    await expect(menu.locator('nav[aria-label="Menu level"]')).toHaveCount(0);
    const groups = menu.getByTestId("palette-tree-group");
    expect((await groups.evaluateAll((els) => els.map((e) => e.getAttribute("data-node-id")))).every((id) => id!.startsWith("mechanisms."))).toBe(true);

    // Processing folds and unfolds in place.
    const processing = groups.filter({ hasText: /^Processing/ });
    await expect(processing).toHaveAttribute("aria-expanded", "false");
    await expect(menu.locator('[data-type="KWTAMechanism"]')).toHaveCount(0);
    await processing.click();
    await expect(processing).toHaveAttribute("aria-expanded", "true");
    await expect(menu.locator('[data-type="KWTAMechanism"]')).toBeVisible();
    // Remembered: closed and opened again, it is still unfolded.
    await category(page, "mechanisms").click();
    await expect(menu).toHaveCount(0);
    await category(page, "mechanisms").click();
    await expect(menu.getByTestId("palette-tree-group").filter({ hasText: /^Processing/ })).toHaveAttribute("aria-expanded", "true");
    await menu.getByTestId("palette-tree-group").filter({ hasText: /^Processing/ }).click();
    await expect(menu.locator('[data-type="KWTAMechanism"]')).toHaveCount(0);

    // Picking a component picks it up and closes the menu.
    await menu.locator('[data-testid="palette-section"][data-section="mechanisms#common"] [data-type="DDM"]').click();
    await expect(menu).toHaveCount(0);
    await expect(category(page, "mechanisms")).toHaveAttribute("data-picked", "DDM");
  });

  test("the keyboard folds, unfolds and picks in a strip tree", async ({ page }) => {
    await open(page, "strip");
    await category(page, "mechanisms").focus();
    await page.keyboard.press("Enter");
    const menu = page.getByTestId("palette-compact-flyout");
    await expect(focused(page)).toHaveAttribute("data-testid", "palette-item-pick");
    // #707: the Processing group is below every component, the menu's last row.
    await page.keyboard.press("End");
    await expect(focused(page)).toHaveAttribute("data-node-id", "mechanisms.processing");
    // Right unfolds, Left folds, focus staying on the group.
    await page.keyboard.press("ArrowRight");
    await expect(focused(page)).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("ArrowLeft");
    await expect(focused(page)).toHaveAttribute("aria-expanded", "false");
    // Enter folds and unfolds too.
    await page.keyboard.press("Enter");
    await expect(focused(page)).toHaveAttribute("aria-expanded", "true");
    // Right on an open group goes in; Left on a component comes back out.
    await page.keyboard.press("ArrowRight");
    await expect(focused(page)).toHaveAttribute("data-testid", "palette-item-pick");
    await page.keyboard.press("ArrowLeft");
    await expect(focused(page)).toHaveAttribute("data-node-id", "mechanisms.processing");
    // Down into the group, and Enter picks the component.
    await page.keyboard.press("ArrowDown");
    const type = await focused(page).evaluate((e) => e.closest("[data-testid=palette-item]")?.getAttribute("data-type"));
    expect(type).toBeTruthy();
    await page.keyboard.press("Enter");
    await expect(menu).toHaveCount(0);
    await expect(page.getByTestId("keyboard-placement")).toBeFocused();
    await page.keyboard.press("Escape");
  });

  test("each category's strip tree has the open panel's structure", async ({ page }) => {
    await open(page, "strip");
    const ids = await page.getByTestId("palette-category").evaluateAll((els) => els.map((e) => e.getAttribute("data-category")!));
    expect(ids.length).toBeGreaterThan(0);
    const strip: Record<string, string[]> = {};
    for (const id of ids) {
      await category(page, id).click();
      const body = page.getByTestId("palette-flyout-body");
      await unfoldAll(body);
      strip[id] = await shape(body);
      await page.getByTestId("palette-flyout-close").click();
    }
    // The open panel shares the fold state, so the same groups are unfolded.
    await page.getByTestId("palette-strip-expand").click();
    const sidebar = page.getByTestId("palette-sidebar");
    for (const id of ids) {
      const root = sidebar.locator(`[data-tree-group="${id}"]`);
      const row = root.locator(":scope > button");
      if ((await row.getAttribute("aria-expanded")) === "false") await row.click();
      expect((await shape(root)).slice(1), id).toEqual(strip[id]);
    }
  });
});

/** The kinds of a level's own sections, in order ("items" or "groups"). */
const levelKinds = (root: Locator) =>
  root.locator(':scope > [data-testid="palette-section"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-kind")!));

async function expectItemsFirst(mechanisms: Locator, processing: Locator) {
  // Mechanisms: Common, then its components, then the Processing group last.
  const kinds = await levelKinds(mechanisms);
  expect(kinds.at(-1)).toBe("groups");
  expect(kinds.slice(0, -1).every((k) => k === "items")).toBe(true);
  // Processing, unfolded: only components, its base first.
  const inner = processing.locator("xpath=..");
  expect((await levelKinds(inner)).every((k) => k === "items")).toBe(true);
  await expect(inner.locator('[data-testid="palette-item"]').first()).toHaveAttribute("data-type", "ProcessingMechanism");
  // No row of the whole tree is a component after a group at the same level.
  const late = await mechanisms.evaluate((root) => {
    const bad: string[] = [];
    const levels = [root, ...Array.from(root.querySelectorAll<HTMLElement>("[data-tree-group]"))];
    for (const level of levels) {
      let seenGroup = false;
      for (const sec of Array.from(level.querySelectorAll(':scope > [data-testid="palette-section"]'))) {
        if (sec.getAttribute("data-kind") === "groups") seenGroup = true;
        else if (seenGroup) bad.push(sec.getAttribute("data-section")!);
      }
    }
    return bad;
  });
  expect(late).toEqual([]);
}

test.describe("Components menus: items first, groups below (#707)", { tag: "@ci" }, () => {
  test("Mechanisms ▸ Processing lists components before groups, in the strip tree and the open panel", async ({ page }) => {
    await open(page, "strip");
    await category(page, "mechanisms").click();
    const body = page.getByTestId("palette-flyout-body");
    const stripProcessing = body.locator('[data-testid="palette-tree-group"][data-node-id="mechanisms.processing"]');
    await stripProcessing.click();
    await expect(stripProcessing).toHaveAttribute("aria-expanded", "true");
    await expectItemsFirst(body, stripProcessing);
    // The keyboard goes down the rows in the order they are drawn.
    const rows = await body.locator("[data-flyout-item]").count();
    await body.locator("[data-flyout-item]").first().focus();
    const visited: string[] = [];
    for (let i = 0; i < rows; i++) {
      visited.push(await focused(page).evaluate((e) => e.getAttribute("data-node-id") ?? e.closest("[data-type]")?.getAttribute("data-type") ?? ""));
      await page.keyboard.press("ArrowDown");
    }
    const drawn = await body.locator("[data-flyout-item]").evaluateAll((els) =>
      els.map((e) => e.getAttribute("data-node-id") ?? e.closest("[data-type]")?.getAttribute("data-type") ?? ""));
    expect(visited).toEqual(drawn);
    await page.getByTestId("palette-flyout-close").click();

    await page.getByTestId("palette-strip-expand").click();
    const panel = page.getByTestId("palette-sidebar").locator('[data-tree-group="mechanisms"]');
    const row = panel.locator(":scope > button");
    if ((await row.getAttribute("aria-expanded")) === "false") await row.click();
    const panelProcessing = panel.locator('[data-testid="palette-tree-group"][data-node-id="mechanisms.processing"]');
    await expect(panelProcessing).toHaveAttribute("aria-expanded", "true");
    await expectItemsFirst(panel, panelProcessing);
  });
});

test.describe("LeabraMechanism is not in the Components panel (#708)", { tag: "@ci" }, () => {
  test("searching Leabra finds nothing, in the open panel and in a strip menu", async ({ page }) => {
    await open(page, "open");
    const sidebar = page.getByTestId("palette-sidebar");
    await sidebar.getByLabel("Search components").fill("Leabra");
    await expect(sidebar.getByText("No matching components")).toBeVisible();
    await expect(sidebar.locator('[data-type="LeabraMechanism"]')).toHaveCount(0);
    await sidebar.getByLabel("Search components").fill("");
    await page.getByTestId("palette-fold").click();
    await category(page, "mechanisms").click();
    await page.keyboard.type("Leabra");
    const menu = page.getByTestId("palette-compact-flyout");
    await expect(menu.getByTestId("palette-flyout-results")).toContainText("Results (0)");
    await expect(menu.locator('[data-type="LeabraMechanism"]')).toHaveCount(0);
  });
});
