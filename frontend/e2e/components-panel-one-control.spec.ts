/**
 * The Components panel opens and folds like the other panels (#553).
 *
 * The code editor and the bottom panel each have one control, the tab on
 * their edge, and everything else that shows or hides them (the View menu,
 * a key) does exactly what the tab does; collapsed, the tab is still there.
 * The Components panel used to have a ✕ inside it, and ◧ / ⌘4 / the Layout
 * menu, that hid it outright with no tab left to bring it back.
 *
 * Now it has two states, open (the word list) and folded (the icon strip),
 * and it is never hidden. Every way in or out is driven here: its edge tab,
 * ⌘4, View ▸ Components panel (open), the layout presets (the graph
 * toolbar's ◧ went, #608 decision 2),
 * the canvas menu's Show Components…, the "How the panel starts" setting, and
 * an old remembered hide. After each, the tab is on screen and brings the
 * panel back. The same contract is checked on the code editor and the bottom
 * panel, so the three are compared, not just described.
 */
import { readOnlyTest as test, expect } from "./test-base";
import type { Locator, Page } from "@playwright/test";
import { tip } from "./tip";

async function openStroop(page: Page) {
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("file-menu-open").click(); // the catalogs are in File ▸ Open (#712)
  await page.getByText("Stroop").first().click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
}

/** Really on screen: the element is what lies at its own centre. */
async function expectOnScreen(tab: Locator) {
  await expect(tab).toBeVisible();
  await expect
    .poll(() =>
      tab.evaluate((el) => {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return false;
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return hit !== null && (hit === el || el.contains(hit));
      }),
    )
    .toBe(true);
}

interface PanelUnderTest {
  name: string;
  /** The edge tab, whatever state the panel is in. */
  tab: (page: Page) => Locator;
  /** The View menu row and the key that show it. */
  row: string;
  key: string;
}

const PANELS: PanelUnderTest[] = [
  { name: "the code editor", tab: (p) => p.getByTestId("code-pane-toggle"), row: "layout-menu-panel-code", key: "ControlOrMeta+2" },
  { name: "the bottom panel", tab: (p) => p.getByTestId("bottom-panel-collapse"), row: "layout-menu-panel-bottom", key: "ControlOrMeta+3" },
  {
    name: "the Components panel",
    tab: (p) => p.getByTestId("palette-handle").getByRole("button"),
    row: "layout-menu-panel-palette",
    key: "ControlOrMeta+4",
  },
];

async function isOpen(tab: Locator): Promise<boolean> {
  return (await tab.getAttribute("aria-expanded")) === "true";
}

/** Did this control flip the panel, and is the tab still on screen? */
async function expectFlips(page: Page, panel: PanelUnderTest, act: () => Promise<void>) {
  const tab = panel.tab(page);
  const was = await isOpen(tab);
  await act();
  await expect(tab, `${panel.name}: one press flips it`).toHaveAttribute("aria-expanded", String(!was));
  await expectOnScreen(tab);
}

async function layoutRow(page: Page, testid: string) {
  await page.getByTestId("layout-menu-button").click();
  await page.getByTestId("view-menu-panels").click(); // View ▸ Panels (#607)
  await page.getByTestId("layout-menu-list").getByTestId(testid).click();
  // Escape closes Panels ▸, then the View menu (#607).
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("layout-menu-list")).toBeHidden();
}

async function preset(page: Page, label: string) {
  await page.getByTestId("layout-menu-button").click();
  await page.getByTestId("view-menu-panels").click(); // View ▸ Panels (#607)
  // The arrangements are in View ▸ Panels (#712, #607).
  await page.getByTestId("view-menu-panels-list").getByRole("menuitem", { name: label, exact: true }).click();
  await expect(page.getByTestId("layout-menu-list")).toBeHidden();
}

test.describe("the Components panel has one control, like the other panels (#553)", { tag: "@ci" }, () => {
  test("each panel's tab, Layout row and key do the same, and its tab never goes", async ({ page }) => {
    await openStroop(page);
    for (const panel of PANELS) {
      const tab = panel.tab(page);
      await expectOnScreen(tab);
      // The tab: collapse, then back.
      await expectFlips(page, panel, () => tab.click());
      await expectFlips(page, panel, () => tab.click());
      // The View menu row: the same flip, and back.
      await expectFlips(page, panel, () => layoutRow(page, panel.row));
      await expectFlips(page, panel, () => layoutRow(page, panel.row));
      // The key: the same flip, and back.
      await expectFlips(page, panel, () => page.keyboard.press(panel.key));
      await expectFlips(page, panel, () => page.keyboard.press(panel.key));
    }
  });

  test("open and folded are its only states: the tab and the canvas menu", async ({ page }) => {
    await openStroop(page);
    const palette = page.getByTestId("palette-sidebar");
    const width = async () => (await palette.boundingBox())?.width ?? 0;
    // #608 decision 2: no ◧ in the graph toolbar.
    await expect(page.getByTestId("palette-toggle")).toHaveCount(0);

    // No toggle inside the panel any more: the ✕ that hid it outright is gone.
    await expect(palette.locator(tip("Close palette"))).toHaveCount(0);
    await expect(page.locator(tip("Hide object palette"))).toHaveCount(0);

    // Open: the word list, the tab says fold.
    await expect(palette.getByTestId("palette-fold")).toBeVisible();

    // The tab folds it to the strip; the strip keeps its tab.
    await palette.getByTestId("palette-fold").click();
    await expect.poll(width).toBe(48);
    await expectOnScreen(palette.getByTestId("palette-strip-expand"));
    // ...and again, from the strip: the tab opens it, never hides it.
    await palette.getByTestId("palette-strip-expand").click();
    await expect.poll(width).toBe(260);
    await expectOnScreen(palette.getByTestId("palette-fold"));
    await palette.getByTestId("palette-fold").click();
    await expect.poll(width).toBe(48);

    // The canvas menu's Show Components… opens it.
    const pane = (await page.locator(".react-flow__pane").boundingBox())!;
    await page.mouse.click(pane.x + pane.width - 40, pane.y + 30, { button: "right" });
    await page.getByTestId("canvas-menu-components").click();
    await expect.poll(width).toBe(260);
    await expectOnScreen(palette.getByTestId("palette-fold"));
  });

  test("the layout presets fold it, never hide it, and Everything opens it", async ({ page }) => {
    await openStroop(page);
    const palette = page.getByTestId("palette-sidebar");
    for (const label of ["Graph only", "Code + Graph", "Graph + Inspector"]) {
      await preset(page, label);
      await expect(palette).toBeVisible();
      await expectOnScreen(palette.getByTestId("palette-strip-expand"));
      // Its tab brings it back.
      await palette.getByTestId("palette-strip-expand").click();
      await expectOnScreen(palette.getByTestId("palette-fold"));
    }
    await preset(page, "Graph only");
    await preset(page, "Everything");
    await expectOnScreen(palette.getByTestId("palette-fold"));
  });

  test("the opening setting shows its choice, and the tab stays", async ({ page }) => {
    await openStroop(page);
    const palette = page.getByTestId("palette-sidebar");
    for (const value of ["strip", "open"] as const) {
      await page.getByTestId("settings-button").click();
      await page.getByTestId("settings-section-appearance").click();
      await page.getByTestId("setting-components-start").selectOption(value);
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("settings-panel")).toBeHidden();
      await expectOnScreen(palette.getByTestId(value === "strip" ? "palette-strip-expand" : "palette-fold"));
    }
  });

  test("a hide or fold remembered from before is ignored: it starts as the setting says (#858)", async ({ page }) => {
    // What ✕, ◧ or ⌘4 used to store; it hid the panel, then folded it, at the next launch.
    await page.addInitScript(() => localStorage.setItem("psyneuview_palette_open", "false"));
    await openStroop(page);
    const palette = page.getByTestId("palette-sidebar");
    await expect(palette).toBeVisible();
    // The suite's setting is Open (word list).
    const fold = palette.getByTestId("palette-fold");
    await expectOnScreen(fold);
    await fold.click();
    await expectOnScreen(palette.getByTestId("palette-strip-expand"));
  });
});
