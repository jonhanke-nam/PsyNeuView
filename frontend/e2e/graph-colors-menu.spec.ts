/**
 * Colors ▾ (#607): the graph's colors, in the bar above the graph. It was
 * Graph Style ▾ (#863), and before that the lower panel's Style tab; the
 * arrowheads and the gap between lines moved to Lines ▾.
 *
 * The lower panel has no Style tab. The menu opens under its button, and its
 * colors still change the graph (with Apply); the arrowhead size, in Lines ▾,
 * applies live. It closes on Escape, its × and a click on its button, and a
 * link to Settings closes its menu first.
 */
import { readOnlyTest as test, expect } from "./test-base";

type Page = import("@playwright/test").Page;

async function openStroop(page: Page) {
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("file-menu-open").click(); // the catalogs are in File ▸ Open (#712)
  await page.getByText("Stroop").first().click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
}

const menu = (page: Page) => page.getByTestId("graph-colors-menu");

async function openMenu(page: Page) {
  await page.getByTestId("graph-colors-button").click();
  await expect(menu(page)).toBeVisible();
}

/** How many elements of the graph's nodes are drawn in this color, inline. */
const nodesIn = (page: Page, rgb: string) =>
  page.evaluate(
    (c) =>
      [...document.querySelectorAll(".react-flow__node, .react-flow__node *")].filter((e) =>
        (e.getAttribute("style") ?? "").replace(/\s/g, "").includes(c),
      ).length,
    rgb,
  );

/** Moves a range slider as a drag would: React hears the input event. */
const slide = (slider: import("@playwright/test").Locator, value: number) =>
  slider.evaluate((el, v) => {
    const input = el as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, String(v));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);

test.describe("Colors ▾ (#607; Graph Style ▾ until then, #863)", { tag: "@ci" }, () => {
  test("replaces the Style tab, and its controls still change the graph", async ({ page }) => {
    test.setTimeout(120_000);
    await openStroop(page);

    // No Style tab in the lower panel any more.
    const tabs = page.locator('[data-pnv-where="Bottom tabs"]');
    await expect(tabs.getByRole("button", { name: "Inspector", exact: true })).toBeVisible();
    await expect(tabs.getByRole("button", { name: "Style", exact: true })).toHaveCount(0);

    // The menu sits in the graph's bar, and holds colors only.
    const button = page.getByTestId("graph-colors-button");
    await expect(button).toHaveText("Colors ▾");
    await openMenu(page);
    for (const heading of ["Node colors, by role", "Line colors"]) {
      await expect(menu(page).getByText(heading, { exact: true })).toBeVisible();
    }
    await expect(menu(page).getByTestId("style-arrowhead-size")).toHaveCount(0);
    for (const role of ["INPUT", "OUTPUT", "SINGLETON", "PROBE", "CONTROL", "CONTROLLER", "LEARNING", "INTERNAL"]) {
      await expect(page.getByTestId(`style-role-color-${role}`)).toBeAttached();
    }
    for (const type of ["MappingProjection", "ControlProjection", "LearningProjection"]) {
      await expect(page.getByTestId(`style-edge-color-${type}`)).toBeAttached();
    }

    // A role color: picked, then applied, and the input nodes take it.
    expect(await nodesIn(page, "rgb(18,52,86)")).toBe(0);
    await page.getByTestId("style-role-color-INPUT").fill("#123456");
    await page.getByTestId("style-apply").click();
    await expect.poll(() => nodesIn(page, "rgb(18,52,86)")).toBeGreaterThan(0);
    await expect(menu(page)).toBeVisible();

    // The arrowhead size, in Lines ▾ now, applies live.
    await page.getByTestId("graph-lines-button").click();
    const head = page.getByTestId("edge-arrowhead").first();
    await expect(head).toBeAttached();
    const before = Number(await head.getAttribute("data-head-size"));
    const slider = page.getByTestId("style-arrowhead-size");
    const was = Number(await slider.inputValue());
    await slide(slider, was === 12 ? 3 : 12);
    await expect.poll(async () => Number(await head.getAttribute("data-head-size"))).not.toBe(before);

    await slide(slider, was);
    await page.getByTestId("graph-lines-button").click();

    // Reset puts the colors back.
    await openMenu(page);
    await page.getByTestId("style-reset").click();
    await expect.poll(() => nodesIn(page, "rgb(18,52,86)")).toBe(0);

    // Escape closes it; so do its × and its button.
    await page.keyboard.press("Escape");
    await expect(menu(page)).toHaveCount(0);
    await expect(button).toBeFocused();
    await openMenu(page);
    await menu(page).getByTestId("dialog-close").click();
    await expect(menu(page)).toHaveCount(0);
    await openMenu(page);
    await button.click();
    await expect(menu(page)).toHaveCount(0);

    // A link to Settings (in Lines ▾) closes its menu, then opens Settings ▸ Appearance.
    await page.getByTestId("graph-lines-button").click();
    await page.getByTestId("style-edge-line-link").click();
    await expect(page.getByTestId("graph-lines-menu")).toHaveCount(0);
    await expect(page.getByTestId("setting-edge-line-width")).toBeVisible();
  });

  test("fits a small window", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 670 });
    await openStroop(page);
    await openMenu(page);
    const box = (await menu(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(1000);
    expect(box.y + box.height).toBeLessThanOrEqual(670);
    // The body scrolls to its last row, Apply and Reset.
    await page.getByTestId("style-apply").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("style-apply")).toBeInViewport();
  });
});
