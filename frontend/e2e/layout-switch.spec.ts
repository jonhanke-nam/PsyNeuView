/**
 * The graph toolbar's layout switch (#607): [Automatic ▾ | Custom ▾].
 *
 * - Clicking a word switches; its ▾ opens that half's menu.
 * - Automatic ▾ lists the styles (Radial and Force only in Developer mode),
 *   marks the Settings default "(default)", and the button names a style
 *   that isn't the default. The pick is the model's own.
 * - Custom ▾ makes a second custom layout, naming both, and the button
 *   names the one in use; the layout files keep their names.
 * - Rearrange and the flips ask first, and Undo puts the nodes back.
 * - A switch is a History step: move a node in Custom, switch to Automatic,
 *   ⌘Z, and the custom layout is back on screen under the Custom label,
 *   with the node where it was moved (#895's finding).
 */
import { mutatingTest as test, expect, answeringOk, openGraphMenuFor } from "./test-base";
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { afterRebuild, trackModelBuilds } from "./showGraphViews";

type Page = import("@playwright/test").Page;

const MODEL = `import psyneulink as pnl

a_in = pnl.TransferMechanism(input_shapes=[2], name='a_in')
b_mid = pnl.TransferMechanism(input_shapes=[2], name='b_mid')
c_out = pnl.TransferMechanism(input_shapes=[2], name='c_out')

switch_demo = pnl.Composition(name='switch_demo')
switch_demo.add_linear_processing_pathway([a_in, b_mid, c_out])
`;

/** A copy with no saved layout beside it, so it opens in Automatic. */
function scratchModel(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "layout-switch-607-"));
  const file = path.join(dir, "switch_demo.py");
  writeFileSync(file, MODEL);
  return file;
}

async function openModel(page: Page, model: string) {
  await page.goto("/");
  trackModelBuilds(page);
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await prompt.press("Enter");
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
  await expect(page.locator(".react-flow__node")).toHaveCount(3, { timeout: 60_000 });
  await page.locator(".react-flow__controls-fitview").click();
}

const sw = (page: Page) => page.getByTestId("layout-switch");
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);
/** Where a node is drawn, in the graph's own coordinates. */
const placeOf = (page: Page, id: string) => node(page, id).evaluate((el) => (el as HTMLElement).style.transform);
const allPlaces = async (page: Page) => ({
  a: await placeOf(page, "a_in"),
  b: await placeOf(page, "b_mid"),
  c: await placeOf(page, "c_out"),
});

async function toCustom(page: Page) {
  // The switch rebuilds the graph. A drag started before that rebuild landed
  // was lost when it redrew the node under the pointer, and the move never
  // happened (#964), so wait for the rebuild, not only for the label.
  if ((await sw(page).getAttribute("data-mode")) === "auto") {
    await afterRebuild(page, () => page.getByTestId("layout-switch-custom").click());
  } else {
    await page.getByTestId("layout-switch-custom").click();
  }
  await expect(sw(page)).toHaveAttribute("data-mode", "custom");
  await expect(page.locator("html.pnv-busy")).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator(".react-flow__node")).toHaveCount(3);
}

async function dragBy(page: Page, id: string, dx: number, dy: number) {
  const b = (await node(page, id).boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + dx / 2, b.y + b.height / 2 + dy / 2, { steps: 5 });
  await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 5 });
  await page.mouse.up();
}

test.describe("the layout switch (#607)", { tag: "@ci" }, () => {
  test("words switch, ▾ opens the menus, and the labels follow the rules", async ({ page }) => {
    await openModel(page, scratchModel());
    // Automatic, in the default style (the suite's is Layered): just "Automatic".
    await expect(sw(page)).toHaveAttribute("data-mode", "auto");
    await expect(page.getByTestId("layout-switch-automatic")).toHaveText("Automatic");
    await expect(page.getByTestId("layout-switch-automatic")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("layout-switch-custom")).toHaveText("Custom");
    await expect(page.getByTestId("layout-switch-custom")).toHaveAttribute("data-tip", /^Your own node positions\. Kept automatically as you move nodes/);

    // Automatic ▾: the styles, the default tagged after its name (the suite's
    // is Standard), show_graph's arrangement for everyone (#913), no developer styles.
    await page.getByTestId("layout-automatic-menu-button").click();
    const menu = page.getByTestId("layout-automatic-menu");
    await expect(menu).toBeVisible();
    await expect(page.getByTestId("layout-style-option-layered")).toContainText("Standard (default)");
    await expect(page.getByTestId("layout-style-option-showgraph")).toContainText("show_graph");
    await expect(page.getByTestId("layout-style-option-radial")).toHaveCount(0);
    await expect(page.getByTestId("layout-style-option-force")).toHaveCount(0);
    await expect(page.getByTestId("graph-view-option-direction")).toBeVisible();
    // Picking a style keeps the menu open, and the button names it.
    await page.getByTestId("layout-style-option-showgraph").click();
    await expect(menu).toBeVisible();
    await expect(page.getByTestId("layout-switch-automatic")).toHaveText("Automatic: show_graph");
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);

    // Clicking Custom switches; its ▾ opens its menu.
    await toCustom(page);
    await page.getByTestId("layout-custom-menu-button").click();
    await expect(page.getByTestId("layout-custom-menu")).toBeVisible();
    for (const id of ["custom-layout-new", "layout-reset", "graph-view-option-flip-y", "graph-view-option-flip-x", "layout-menu-tidy-io-rows"]) {
      await expect(page.getByTestId(id), id).toBeVisible();
    }
    await page.keyboard.press("Escape");

    // The style is this model's own: Settings' default is still Standard.
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-section-appearance").click();
    await expect(page.getByTestId("setting-graph-layout-default")).toHaveValue("layered");
  });

  test("a second custom layout names both, and the button names the one in use", async ({ page }) => {
    const model = scratchModel();
    await openModel(page, model);
    await toCustom(page);
    await dragBy(page, "a_in", 60, 0);
    await page.getByTestId("layout-custom-menu-button").click();
    await page.getByTestId("custom-layout-new").click();
    const dialog = page.getByTestId("custom-layout-name-dialog");
    await expect(dialog).toBeVisible();
    // The layout in use until now is named too, "Original" to start with.
    await expect(page.getByTestId("custom-layout-first-name-input")).toHaveValue("Original");
    await page.getByTestId("custom-layout-name-input").fill("Talk version");
    await page.getByTestId("custom-layout-name-ok").click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId("layout-switch-custom")).toHaveText("Custom: Talk version");
    // "Default" never shows; the files keep their names. (Custom ▾ may still be open.)
    await openGraphMenuFor(page, "custom-layout-new");
    const menu = page.getByTestId("layout-custom-menu");
    await expect(menu).toContainText("Original");
    await expect(menu).toContainText("Talk version");
    await expect(menu).not.toContainText("Default");
    // Beside the model or in its .psyneuview folder, wherever placement puts them.
    const dir = path.dirname(model);
    const files = [dir, path.join(dir, ".psyneuview")].flatMap((d) =>
      existsSync(d) ? readdirSync(d).filter((f) => f.endsWith(".pnlview.json")) : [],
    );
    expect(files.sort()).toEqual(["switch_demo.Talk-version.pnlview.json", "switch_demo.pnlview.json"]);
    // Back to Original.
    await page.getByTestId("custom-layout-option-Default").click();
    await expect(page.getByTestId("layout-switch-custom")).toHaveText("Custom: Original");
  });

  test("Flip and Rearrange ask first, and Undo puts the nodes back", async ({ page }) => {
    await openModel(page, scratchModel());
    await toCustom(page);
    await dragBy(page, "a_in", 80, 0);
    const before = await allPlaces(page);

    // Flip up–down: asked, done, undone.
    await page.getByTestId("layout-custom-menu-button").click();
    await answeringOk(page, () => page.getByTestId("graph-view-option-flip-y").click());
    await expect.poll(() => allPlaces(page)).not.toEqual(before);
    await expect(sw(page)).toHaveAttribute("data-mode", "custom");
    await page.getByTestId("undo-button").click();
    await expect.poll(() => allPlaces(page)).toEqual(before);
    // An Undo's own reload is kept out of History for two seconds after it;
    // a step taken sooner wasn't recorded (seen here; a gap older than #607).
    await page.waitForTimeout(2100);

    // Cancel changes nothing.
    await page.getByTestId("layout-custom-menu-button").click();
    page.once("dialog", (d) => void d.dismiss());
    await page.getByTestId("graph-view-option-flip-x").click();
    expect(await allPlaces(page)).toEqual(before);

    // Rearrange from the automatic style: asked, done, undone.
    await page.getByTestId("layout-custom-menu-button").click();
    await answeringOk(page, () => page.getByTestId("layout-reset").click());
    await expect.poll(() => allPlaces(page)).not.toEqual(before);
    await page.getByTestId("undo-button").click();
    await expect.poll(() => allPlaces(page)).toEqual(before);
    await expect(sw(page)).toHaveAttribute("data-mode", "custom");
  });

  test("move in Custom, switch to Automatic, Undo: Custom again, with the move (#895)", async ({ page }) => {
    await openModel(page, scratchModel());
    await toCustom(page);
    await dragBy(page, "a_in", 90, 0);
    const moved = await allPlaces(page);

    await page.getByTestId("layout-switch-automatic").click();
    await expect(sw(page)).toHaveAttribute("data-mode", "auto");
    await expect.poll(() => allPlaces(page)).not.toEqual(moved);
    // The switch is its own step.
    await expect(page.getByTestId("undo-button")).toHaveAttribute("data-tip", /^Undo: Switched to Automatic/);

    // Undo: the custom layout back on screen, under its own label, the node where it was moved.
    await page.getByTestId("undo-button").click();
    await expect(sw(page)).toHaveAttribute("data-mode", "custom");
    await expect.poll(() => allPlaces(page)).toEqual(moved);
    // Every node in view: the view was fitted to it.
    await expect(page.getByTestId("offscreen-nodes-indicator")).toHaveCount(0);

    // Redo: Automatic again.
    await page.getByTestId("redo-button").click();
    await expect(sw(page)).toHaveAttribute("data-mode", "auto");
  });
});
