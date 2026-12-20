/**
 * The app's own tooltip everywhere (#662).
 *
 * - No browser tooltip (`title`) is left on the page in any area: the main
 *   toolbar, the graph and its controls, the panels and tabs, the Inspector,
 *   Run, Learn and Run State, Settings and a dialog. The one allowed
 *   exception is a native dropdown's <option> (src/tooltipGuard.test.ts).
 * - A sample of controls in each area shows the tooltip on keyboard focus,
 *   with its words, describing the control (aria-describedby), inside the
 *   window.
 * - At the window's edges (the top-right Settings button, the bottom-left
 *   canvas controls, a node at the window's right), hovering shows it inside
 *   the window, in a small window too.
 * - Every node says its name and PsyNeuLink type ("driven · TransferMechanism")
 *   on keyboard focus, a plain oval one too; an arrow's tooltip goes by the
 *   pointer.
 */
import { readOnlyTest as test, expect, showSchedulingArrows, openExecution } from "./test-base";
import { readFileSync, writeFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

type Page = import("@playwright/test").Page;
type Locator = import("@playwright/test").Locator;

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "fixtures");
/** A model with scheduling conditions, so the graph has its legend. */
const GSC_MODEL = path.join(FIXTURES, "gsc_afternodes.py");
/** A model with a controller, a node whose shape has a tooltip. */
const CONTROLLER_MODEL = path.join(FIXTURES, "with_controller.py");

async function open(page: Page, size = { width: 1280, height: 800 }, MODEL = GSC_MODEL) {
  await page.setViewportSize(size);
  const dir = mkdtempSync(path.join(tmpdir(), "tooltips-"));
  const file = path.join(dir, path.basename(MODEL));
  writeFileSync(file, readFileSync(MODEL, "utf8"));
  // Scheduling arrows start hidden (#123); shown, the legend explains them.
  await showSchedulingArrows(page);
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await prompt.press("Enter");
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
}

const tooltip = (page: Page) => page.getByTestId("app-tooltip");

/** Elements on the page that would show the browser's tooltip, but options. */
async function browserTooltips(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll("[title], svg title")]
      .filter((el) => el.tagName.toLowerCase() !== "option")
      // PsyNeuLink's own show_graph pictures carry their <title>s (allowed).
      .filter((el) => !el.closest('[data-testid^="show-graph"]'))
      .map((el) => `${el.tagName.toLowerCase()}${el.getAttribute("data-testid") ? `[${el.getAttribute("data-testid")}]` : ""}: ${el.getAttribute("title") ?? el.textContent}`),
  );
}

async function expectInWindow(page: Page) {
  const box = (await tooltip(page).boundingBox())!;
  const vp = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
}

/**
 * Tab, as the keyboard reaches every control: in WebKit (Safari, the Mac
 * app's web view) Tab skips buttons unless the Mac's "Keyboard navigation"
 * is on, and Option-Tab reaches them.
 */
const tab = (page: Page, back = false) =>
  page.keyboard.press(`${back ? "Shift+" : ""}${page.context().browser()?.browserType().name() === "webkit" ? "Alt+" : ""}Tab`);

/** Focus `el` from the keyboard: the tooltip shows at once, with its words. */
async function expectTipOnFocus(page: Page, el: Locator, what: string) {
  await expect(el, what).toBeVisible();
  const words = (await el.getAttribute("data-tip"))!;
  expect(words, `${what} has a data-tip`).toBeTruthy();
  await page.mouse.move(1, 1);
  await el.focus();
  // A Tab away and back: the focus is the keyboard's (:focus-visible).
  await tab(page, true);
  await tab(page);
  await expect(el, `${what} has the focus back`).toBeFocused();
  await expect(tooltip(page), what).toBeVisible();
  await expect(tooltip(page), what).toHaveText(words.replace(/\s+/g, " ").trim());
  await expect(el, what).toHaveAttribute("aria-describedby", /(^|\s)pnv-tooltip(\s|$)/);
  await expectInWindow(page);
  // Escape (any key) puts it away.
  await page.keyboard.press("Shift");
  await expect(tooltip(page)).toHaveCount(0);
}

/** The first visible, focusable control with a tooltip in `scope`. */
function firstTipControl(scope: Locator): Locator {
  return scope
    .locator(":is(button, select, input, a)[data-tip]:not([disabled])")
    .filter({ visible: true })
    .first();
}

async function selectNode(page: Page) {
  await page.locator(".react-flow__node").first().click();
  await page.getByTestId("tab-inspector").click();
}

test.describe("the app's own tooltip everywhere (#662)", { tag: "@ci" }, () => {
  test("no browser tooltip (title) is left in any area", async ({ page }) => {
    await open(page);
    expect(await browserTooltips(page), "toolbar, graph, canvas controls").toEqual([]);
    await selectNode(page);
    expect(await browserTooltips(page), "Inspector").toEqual([]);
    // #868: the Execution tab, with Inputs, Learning and Run state unfolded.
    await openExecution(page, "inputs", "learning", "run-state");
    await expect(page.getByTestId("panel-execution")).toBeVisible();
    expect(await browserTooltips(page), "Execution").toEqual([]);
    await page.getByTestId("settings-button").click();
    await expect(page.getByTestId("settings-panel")).toBeVisible();
    expect(await browserTooltips(page), "Settings").toEqual([]);
    await page.keyboard.press("Escape");
    await page.getByTestId("model-title").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(await browserTooltips(page), "the model's card (a dialog)").toEqual([]);
  });

  test("a sample of controls in each area shows it on keyboard focus, in the window", async ({ page }) => {
    await open(page);
    // Main toolbar.
    await expectTipOnFocus(page, firstTipControl(page.getByTestId("app-toolbar")), "the main toolbar");
    await expectTipOnFocus(page, page.getByTestId("settings-button"), "Settings");
    // Graph toolbar and canvas controls: zoom, Fit, lock, Legend.
    await expectTipOnFocus(page, page.getByTestId("layout-switch-custom"), "Custom, in the layout switch");
    // Zoom in or out, whichever is not disabled (a small graph fits at the largest zoom).
    await expectTipOnFocus(page, page.locator(":is(.react-flow__controls-zoomin, .react-flow__controls-zoomout):not([disabled])").first(), "Zoom");
    await expectTipOnFocus(page, page.locator(".pnv-controls-fit"), "Fit");
    await expectTipOnFocus(page, page.locator(".react-flow__controls-interactive"), "Lock");
    await expectTipOnFocus(page, page.getByTestId("gsc-legend-show").or(page.getByTestId("gsc-legend-hide")), "Legend");
    // Panels and tabs.
    await expectTipOnFocus(page, page.getByTestId("bottom-panel-dock"), "Dock the panel");
    // Inspector.
    await selectNode(page);
    await expectTipOnFocus(page, firstTipControl(page.getByTestId("panel-inspector")), "Inspector");
    // Execution: Run; Learning and Run state (this model doesn't learn, and hasn't run:
    // whatever they show with a tooltip, on hover).
    await openExecution(page);
    await expectTipOnFocus(page, firstTipControl(page.getByTestId("panel-execution")), "Run");
    for (const tab of ["learning", "run-state"] as const) {
      await openExecution(page, tab);
      const tipped = page.getByTestId(`execution-${tab}`).locator("[data-tip]").filter({ visible: true }).first();
      if ((await tipped.count()) === 0) continue;
      await page.mouse.move(1, 1);
      await tipped.hover();
      await expect(tooltip(page), tab).toBeVisible();
      await expectInWindow(page);
    }
    // Settings, and its dialog's ×.
    await page.getByTestId("settings-button").click();
    const settings = page.getByTestId("settings-panel");
    await expectTipOnFocus(page, firstTipControl(settings), "Settings panel");
    await expectTipOnFocus(page, settings.getByTestId("dialog-close").first(), "a dialog's ×");
    await page.keyboard.press("Escape");
  });

  test("at the window's edges, hovering keeps it in the window, in a small window too; nodes and arrows", async ({ page }) => {
    await open(page, { width: 900, height: 600 }, CONTROLLER_MODEL);
    const hoverShows = async (el: Locator, what: string) => {
      await page.mouse.move(450, 300);
      await expect(tooltip(page)).toHaveCount(0);
      await el.hover();
      await expect(tooltip(page), what).toBeVisible();
      await expectInWindow(page);
    };
    await hoverShows(page.getByTestId("settings-button"), "Settings, at the top right");
    // A disabled control says why on hover too ("Nothing to undo").
    await expect(page.getByTestId("undo-button")).toBeDisabled();
    await hoverShows(page.getByTestId("undo-button"), "Undo, disabled");
    await expect(tooltip(page)).toHaveText("Nothing to undo");
    await hoverShows(page.locator(".react-flow__controls-interactive"), "Lock, at the bottom left");
    await hoverShows(page.locator(".pnv-controls-fit"), "Fit");
    await hoverShows(page.locator(".react-flow__node [data-tip]:not(.react-flow__handle)").filter({ visible: true }).last(), "a node");
    // Nodes: the node's own wrapper takes the focus; its shape's tooltip shows.
    const node = page.locator(".react-flow__node").filter({ has: page.locator("[data-tip]:not(.react-flow__handle)") }).first();
    const shape = node.locator("[data-tip]:not(.react-flow__handle)").filter({ visible: true }).first();
    const words = (await shape.getAttribute("data-tip"))!;
    await node.focus();
    await tab(page, true);
    await tab(page);
    await expect(node).toBeFocused();
    await expect(tooltip(page)).toHaveText(words.replace(/\s+/g, " ").trim());
    await expectInWindow(page);
    // Every node, a plain one too, says its name and PsyNeuLink type first.
    await expect(tooltip(page)).toHaveText(/^\S.* · [A-Za-z]+/);
    const plain = page.locator(".react-flow__node").filter({ has: page.locator('[data-node-shape="oval"]') }).first();
    await plain.focus();
    await tab(page, true);
    await tab(page);
    await expect(plain).toBeFocused();
    await expect(tooltip(page)).toHaveText(/^\S.* · [A-Za-z]*Mechanism$/);
    await expectInWindow(page);

    // An arrow: by the pointer, inside the window.
    const mid = await page.locator(".projection-edge-hit").first().evaluate((el) => {
      const p = el as SVGPathElement;
      const at = p.getPointAtLength(p.getTotalLength() / 2);
      const m = p.getScreenCTM()!;
      return { x: m.a * at.x + m.c * at.y + m.e, y: m.b * at.x + m.d * at.y + m.f };
    });
    await page.mouse.move(450, 300);
    await expect(tooltip(page)).toHaveCount(0);
    await page.mouse.move(mid.x, mid.y, { steps: 4 });
    await expect(tooltip(page), "an arrow").toBeVisible();
    await expectInWindow(page);
  });
});
