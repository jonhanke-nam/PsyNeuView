/**
 * The Components menu's order (#769): Compositions, Mechanisms, Projections,
 * Functions, Conditions, in the icon strip, the open panel, search and Favorites, and
 * under the Tab key. Set once, in constants/pnlTypes.ts's PANEL_CATEGORIES.
 */
import type { Page } from "@playwright/test";
import path from "path";
import { readOnlyTest as test, expect } from "./test-base";

const ORDER = ["Compositions", "Mechanisms", "Projections", "Functions", "Conditions"];
const IDS = ORDER.map((n) => n.toLowerCase());
/** One component of each, starred in another order. */
const ONE_OF_EACH = ["Composition", "TransferMechanism", "MappingProjection", "Logistic"];

async function open(page: Page, start: "strip" | "open") {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(({ start, starred }) => {
    localStorage.setItem("psyneuview.components.start", start);
    localStorage.setItem("psyneuview.components.stripLabels", "true");
    localStorage.setItem("psyneuview_palette_favorites", JSON.stringify(starred));
  }, { start, starred: [...ONE_OF_EACH].reverse() });
  await page.goto("/");
  await expect(page.getByTestId("palette-sidebar")).toBeVisible();
  // Conditions come once the list is read from PsyNeuLink (#770).
  await expect(start === "strip"
    ? page.locator('[data-testid="palette-category"][data-category="conditions"]')
    : page.getByTestId("palette-sidebar").getByText("Conditions", { exact: true })).toBeVisible({ timeout: 30_000 });
}
const palette = (page: Page) => page.getByTestId("palette-sidebar");

async function shot(page: Page, name: string) {
  if (process.env.SHOTS_DIR) await palette(page).screenshot({ path: path.join(process.env.SHOTS_DIR, `${name}.png`) });
}

/** Press Tab from `from` and keep the categories the focus reaches, in order. */
async function tabThrough(page: Page, from: string): Promise<string[]> {
  await page.locator(from).first().focus();
  const reached: string[] = [];
  for (let i = 0; i < 40 && reached.length < ORDER.length; i++) {
    await page.keyboard.press("Tab");
    const name = await page.evaluate((names) => {
      const el = document.activeElement as HTMLElement | null;
      const text = (el?.getAttribute("aria-label") ?? el?.textContent ?? "").replace(/­/g, "");
      return el?.closest('[data-testid="palette-sidebar"]') ? names.find((n) => text.includes(n)) ?? null : null;
    }, ORDER);
    if (name && !reached.includes(name)) reached.push(name);
  }
  return reached;
}

test.describe("the Components menu's order (#769)", { tag: "@ci" }, () => {
  test("the icon strip, and Tab through it", async ({ page }) => {
    await open(page, "strip");
    await shot(page, "strip");
    const tiles = palette(page).getByTestId("palette-category");
    expect(await tiles.evaluateAll((els) => els.map((e) => e.getAttribute("data-category")))).toEqual(IDS);
    // As drawn, top to bottom, not only as written in the page.
    const tops = await tiles.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    expect(await tabThrough(page, '[data-testid="palette-strip-expand"]')).toEqual(ORDER);
  });

  test("the open panel, and Tab through it; search and Favorites list in the same order", async ({ page }) => {
    await open(page, "open");
    await shot(page, "panel");
    const tops: number[] = [];
    for (const name of ORDER) {
      const heading = palette(page).getByRole("button", { name: new RegExp(`^\\W*${name}\\b`) }).first();
      await expect(heading, name).toBeVisible();
      tops.push((await heading.boundingBox())!.y);
    }
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    expect(await tabThrough(page, 'input[placeholder="Search components…"]')).toEqual(ORDER);

    const listed = () =>
      palette(page).locator('[data-testid="palette-item"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-type")!));
    await page.getByPlaceholder("Search components…").fill("favorite");
    await expect.poll(listed).toEqual(ONE_OF_EACH);
  });
});
