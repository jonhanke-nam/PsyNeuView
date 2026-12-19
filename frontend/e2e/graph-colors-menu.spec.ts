/**
 * Graph Style ▾ (#863): the lower panel's Style tab became a menu in the bar
 * above the graph, beside Advanced Graph View Options ▾.
 *
 * The lower panel has no Style tab. The menu opens under its button, holds
 * the tab's controls in the same groups, and they still change the graph: a
 * role color (with Apply) and the arrowhead size (live). It closes on Escape,
 * its × and a click on its button, and a link to Settings closes it first.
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

const menu = (page: Page) => page.getByTestId("graph-style-menu");

async function openMenu(page: Page) {
  await page.getByTestId("graph-style-button").click();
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

test.describe("Graph Style menu (#863)", { tag: "@ci" }, () => {
  test("replaces the Style tab, and its controls still change the graph", async ({ page }) => {
    test.setTimeout(120_000);
    await openStroop(page);

    // No Style tab in the lower panel any more.
    const tabs = page.locator('[data-pnv-where="Bottom tabs"]');
    await expect(tabs.getByRole("button", { name: "Inspector", exact: true })).toBeVisible();
    await expect(tabs.getByRole("button", { name: "Style", exact: true })).toHaveCount(0);

    // The menu sits in the graph's bar, beside Advanced Graph View Options ▾.
    const button = page.getByTestId("graph-style-button");
    await expect(button).toHaveText("Graph Style ▾");
    await openMenu(page);
    for (const heading of ["Node Role Colors", "Edge Colors", "Arrows", "Edge Spacing", "Nodes"]) {
      await expect(menu(page).getByText(heading, { exact: true })).toBeVisible();
    }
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

    // The arrowhead size applies live.
    const head = page.getByTestId("edge-arrowhead").first();
    await expect(head).toBeAttached();
    const before = Number(await head.getAttribute("data-head-size"));
    const slider = page.getByTestId("style-arrowhead-size");
    const was = Number(await slider.inputValue());
    await slide(slider, was === 12 ? 3 : 12);
    await expect.poll(async () => Number(await head.getAttribute("data-head-size"))).not.toBe(before);

    // Reset puts the colors back.
    await page.getByTestId("style-reset").click();
    await expect.poll(() => nodesIn(page, "rgb(18,52,86)")).toBe(0);
    await slide(slider, was);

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

    // A link to Settings closes the menu, then opens Settings ▸ Appearance.
    await openMenu(page);
    await page.getByTestId("style-edge-line-link").click();
    await expect(menu(page)).toHaveCount(0);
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
