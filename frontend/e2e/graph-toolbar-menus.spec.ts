/**
 * The graph toolbar's view menus (#607): Show ▾, Nodes ▾, Lines ▾, Colors ▾.
 *
 * They replaced Advanced Graph View Options ▾ (#123) and Graph Style ▾
 * (#863). Each is a panel that stays open while you flip several options,
 * closes on Escape, a click outside, its button and its ×, and every option
 * in it still does what it did; the values hold when it is opened again, and
 * across launches.
 */
import { readOnlyTest as test, expect, graphMenuButtonFor } from "./test-base";

type Page = import("@playwright/test").Page;

async function openStroop(page: Page) {
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("file-menu-open").click(); // the catalogs are in File ▸ Open (#712)
  await page.getByText("Stroop").first().click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
}

/** The panel of whichever graph toolbar menu is open. */
const menu = (page: Page) => page.locator('[data-testid="graph-show-menu"], [data-testid="graph-nodes-menu"], [data-testid="graph-lines-menu"], [data-testid="graph-colors-menu"], [data-testid="layout-automatic-menu"], [data-testid="layout-custom-menu"]');

/** Open the menu that holds `option` (Nodes ▾ by default), closing any other. */
async function openMenu(page: Page, option = "graph-view-option-names") {
  const button = page.getByTestId(graphMenuButtonFor(option));
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
  await expect(page.getByTestId(option)).toBeVisible();
}

const loaded = (page: Page) =>
  page.waitForResponse((r) => r.url().includes("/api/model/load") && r.ok(), { timeout: 60_000 });

test.describe("the graph toolbar's view menus (#607)", { tag: "@ci" }, () => {
  test("opens, stays open across two toggles, and closes on Escape", async ({ page }) => {
    await openStroop(page);
    // The toggles left the toolbar, and so did the two menus these replaced.
    await expect(page.getByRole("button", { name: "Roles", exact: true })).toHaveCount(0);
    await expect(page.getByTestId("graph-more-button")).toHaveCount(0);
    await expect(page.getByTestId("graph-view-options-button")).toHaveCount(0);
    await expect(page.getByTestId("graph-style-button")).toHaveCount(0);
    // In order: the layout switch, Show, then Nodes, Lines, Colors.
    const order = await page.getByTestId("graph-toolbar").evaluate((bar) =>
      [...bar.querySelectorAll("[data-testid]")]
        .map((e) => e.getAttribute("data-testid"))
        .filter((id) => ["layout-switch", "graph-show-button", "graph-nodes-button", "graph-lines-button", "graph-colors-button"].includes(id!)),
    );
    expect(order).toEqual(["layout-switch", "graph-show-button", "graph-nodes-button", "graph-lines-button", "graph-colors-button"]);
    // Groups are set apart by space, not lines (the default, #607).
    await expect(page.getByTestId("graph-toolbar").getByTestId("toolbar-group-gap").first()).toHaveAttribute("data-between", "space");

    await openMenu(page);
    const names = page.getByTestId("graph-view-option-names");
    const runOrder = page.getByTestId("graph-view-option-order");
    await expect(names).toBeChecked();
    await expect(runOrder).not.toBeChecked();

    // Two toggles in a row; the panel stays open through both.
    await names.click();
    await expect(menu(page)).toBeVisible();
    await runOrder.click();
    await expect(menu(page)).toBeVisible();
    await expect(names).not.toBeChecked();
    await expect(runOrder).toBeChecked();

    // Escape closes it; the choices hold when it opens again.
    await page.keyboard.press("Escape");
    await expect(menu(page)).toHaveCount(0);
    await openMenu(page);
    await expect(names).not.toBeChecked();
    await expect(runOrder).toBeChecked();

    // Its button, its × and a click outside close it too.
    await page.getByTestId("graph-nodes-button").click();
    await expect(menu(page)).toHaveCount(0);
    await openMenu(page);
    await menu(page).getByTestId("dialog-close").click();
    await expect(menu(page)).toHaveCount(0);
    await openMenu(page);
    // A click on the graph, clear of the panel: the first point of the canvas
    // under the panel's top edge, left or right of it, that is the canvas.
    const spot = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="graph-nodes-menu"]')!.getBoundingClientRect();
      const y = panel.top + 40;
      for (let x = 5; x < window.innerWidth; x += 10) {
        if (x >= panel.left && x <= panel.right) continue;
        if (document.elementFromPoint(x, y)?.classList.contains("react-flow__pane")) return { x, y };
      }
      return null;
    });
    expect(spot, "some of the canvas beside the panel").not.toBeNull();
    await page.mouse.click(spot!.x, spot!.y);
    await expect(menu(page)).toHaveCount(0);
  });

  test("each option still does its job", async ({ page }) => {
    test.setTimeout(120_000);
    await openStroop(page);
    await openMenu(page);

    // Nodes: names and the run-order badge show and hide on the canvas.
    const nodeNames = page.locator('.react-flow__node [data-testid="node-name"]');
    await expect(nodeNames.first()).toBeVisible();
    await page.getByTestId("graph-view-option-names").click();
    await expect(nodeNames).toHaveCount(0);
    await page.getByTestId("graph-view-option-names").click();
    await expect(nodeNames.first()).toBeVisible();

    const orderBadges = page.locator('[data-testid="node-order-badge"]');
    await expect(orderBadges).toHaveCount(0);
    await page.getByTestId("graph-view-option-order").click();
    await expect(orderBadges.first()).toBeVisible();
    await page.getByTestId("graph-view-option-order").click();
    await expect(orderBadges).toHaveCount(0);

    // Lines: the direction arrows on each line.
    await openMenu(page, "graph-view-option-arrows");
    const arrowheads = page.getByTestId("edge-arrowhead");
    const arrows = page.getByTestId("graph-view-option-arrows");
    const arrowsOn = await arrows.isChecked();
    await arrows.click();
    if (arrowsOn) await expect(arrowheads).toHaveCount(0);
    else await expect(arrowheads.first()).toBeAttached();
    await arrows.click();

    // Every other on/off option flips, and flips back. Full type names are
    // in the tags, so the tags are on for it (#607 B10).
    for (const id of [
      "graph-view-option-elements",
      "graph-view-option-types",
      "graph-view-option-roles",
      "graph-view-option-dims",
      "toolbar-show-ports",
      "graph-view-option-line-names",
      "graph-view-option-bundle-edges",
    ]) {
      await openMenu(page, id);
      if (id === "graph-view-option-types" && !(await page.getByTestId("graph-view-option-elements").isChecked()))
        await page.getByTestId("graph-view-option-elements").click();
      const box = page.getByTestId(id);
      const was = await box.isChecked();
      await box.click();
      await expect(box, id).toBeChecked({ checked: !was });
      await box.click();
      await expect(box, id).toBeChecked({ checked: was });
    }

    // The selects: line style, and direction (for the Layered layout).
    await openMenu(page, "graph-view-option-edge-style");
    const style = page.getByTestId("graph-view-option-edge-style");
    const styleWas = await style.inputValue();
    await style.selectOption(styleWas === "straight" ? "spline" : "straight");
    await expect(style).not.toHaveValue(styleWas);
    await style.selectOption(styleWas);
    await openMenu(page, "graph-view-option-direction");
    const direction = page.getByTestId("graph-view-option-direction");
    if (await direction.isEnabled()) {
      const dirWas = await direction.inputValue();
      await direction.selectOption(dirWas === "TB" ? "LR" : "TB");
      await expect(direction).not.toHaveValue(dirWas);
      await direction.selectOption(dirWas);
    }

    // What the graph shows: each rebuilds the graph, as More ▾ did.
    await openMenu(page, "graph-view-option-cims");
    await expect(menu(page)).toContainText("Each item rebuilds the graph");
    for (const id of ["graph-view-option-cims", "graph-view-option-inactive"]) {
      const box = page.getByTestId(id);
      const was = await box.isChecked();
      await Promise.all([loaded(page), box.click()]);
      await expect(box, id).toBeChecked({ checked: !was });
      await Promise.all([loaded(page), box.click()]);
      await expect(box, id).toBeChecked({ checked: was });
    }

    // Still open after all of it.
    await expect(menu(page)).toBeVisible();

    // Scheduling arrows have their one control in Settings; the row goes there.
    await openMenu(page, "graph-view-option-scheduling-arrows");
    await page.getByTestId("graph-view-option-scheduling-arrows").click();
    await expect(menu(page)).toHaveCount(0);
    await expect(page.getByTestId("setting-graph-scheduling-arrows")).toBeVisible();
  });

  test("works from the keyboard", async ({ page }) => {
    await openStroop(page);
    const button = page.getByTestId("graph-nodes-button");
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(menu(page)).toBeVisible();
    // The focus moves into the panel: Tab reaches its × and then the first option.
    await page.keyboard.press("Tab");
    await expect(menu(page).getByTestId("dialog-close")).toBeFocused();
    await page.keyboard.press("Tab");
    const names = page.getByTestId("graph-view-option-names");
    await expect(names).toBeFocused();
    await page.keyboard.press("Space");
    await expect(names).not.toBeChecked();
    await expect(menu(page)).toBeVisible();
    // Escape closes it and hands the focus back to its button.
    await page.keyboard.press("Escape");
    await expect(menu(page)).toHaveCount(0);
    await expect(button).toBeFocused();
  });

  test("fits a small window, above the panel dividers", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 670 });
    await openStroop(page);
    await openMenu(page);
    const box = (await menu(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(1000);
    expect(box.y + box.height).toBeLessThanOrEqual(670);
    // Wherever a vertical divider crosses the panel, the panel is on top.
    const onTop = await page.evaluate(
      ({ b }) => {
        const sashes = [...document.querySelectorAll('[data-pnv-panel-handle="vertical"]')]
          .map((e) => e.getBoundingClientRect())
          .filter((r) => r.height > r.width);
        return sashes
          .map((r) => r.x + r.width / 2)
          .filter((x) => x > b.x + 2 && x < b.x + b.width - 2)
          .map((x) => !!document.elementFromPoint(x, b.y + b.height / 2)?.closest('[data-testid="graph-nodes-menu"]'));
      },
      { b: box },
    );
    expect(onTop.every(Boolean)).toBe(true);
  });

  test("Full type names sit under Type and role tags, and wait for them (#607 B10)", async ({ page }) => {
    await openStroop(page);
    await openMenu(page, "graph-view-option-types");
    const tags = page.getByTestId("graph-view-option-elements");
    const types = page.getByTestId("graph-view-option-types");
    if (await tags.isChecked()) await tags.click();
    await expect(types).toBeDisabled();
    await tags.click();
    await expect(types).toBeEnabled();
  });

  test("the options are remembered across launches (#607)", async ({ page }) => {
    await openStroop(page);
    await openMenu(page, "graph-view-option-line-names");
    const lineNames = page.getByTestId("graph-view-option-line-names");
    const was = await lineNames.isChecked();
    await lineNames.click();
    await page.keyboard.press("Escape");
    await page.reload();
    await openStroop(page);
    await openMenu(page, "graph-view-option-line-names");
    await expect(page.getByTestId("graph-view-option-line-names")).toBeChecked({ checked: !was });
  });
});
