/**
 * Custom Playwright test fixtures for the PsyNeuView E2E suite (#147).
 *
 * Two flavors — pick at the import site:
 *   - `readOnlyTest`: no per-test reset. Use for tests that only read
 *     backend state (the app-shell smoke is the canonical example).
 *   - `mutatingTest`: POSTs /api/test/reset before each test, which
 *     clears PSYNEUVIEW_WORKING_DIR and restarts the warm worker. Use
 *     when a test loads a demo, edits source, runs a model, etc.
 *
 * Every spec in e2e/tutorials starts from a clean state, with either one
 * (#760): they open the same bundled models, and one saves into them.
 *
 * `mutatingTest` is markedly slower because the warm worker re-imports
 * PsyNeuLink on every restart (~1.7s). Don't reach for it unless the
 * test actually mutates state.
 */

import { test as base, expect } from "@playwright/test";

/**
 * Key holding the Open menu's folded sections (#845, #1135).
 * Kept as a literal rather than imported from src — the e2e suite drives the
 * built app from outside, and shouldn't compile app modules into the tests.
 */
const COLLAPSED_SECTIONS_KEY = "psyneuview.openMenu.collapsedSections";
const SHOWN_DEV_SECTIONS_KEY = "psyneuview.openMenu.shownDevSections";
const DEV_SECTIONS = ["examples", "references", "demos"];
/**
 * Key holding the answer to the first-launch orientation offer (#1310). The
 * harness answers it ("never") so no spec meets the dialog by surprise; a
 * spec about the offer removes the key in its own `addInitScript`.
 */
const ORIENTATION_OFFER_KEY = "psyneuview.orientation.offer";
/**
 * The show_graph tab's developer's setting (#856), off by default now. The
 * suite was written with the tab there, so the harness turns it on; a spec
 * about the default removes the key in its own `addInitScript`.
 */
const SHOW_GRAPH_TAB_KEY = "psyneuview.bottomTabs.showGraph";
/**
 * The one-time "The show_graph tab is now a developer setting" notice (#856): the harness's seeded
 * keys make every test look like an existing user, so the harness marks it
 * seen; a spec about the notice sets the key to "pending" itself.
 */
const SHOW_GRAPH_NOTICE_KEY = "psyneuview.bottomTabs.showGraphNotice";
/**
 * The ⚙ Settings button (#936), off by default now, and its one-time note for
 * existing users. Over a hundred specs open Settings with the gear, so the
 * harness shows it and marks the note seen; a spec about the default or the
 * note removes the keys in its own `addInitScript`.
 */
const SETTINGS_BUTTON_KEY = "psyneuview.toolbar.settingsButton";
const SETTINGS_BUTTON_NOTICE_KEY = "psyneuview.toolbar.settingsButtonNotice";
/** Folded Tutorials-menu sections (#8). Kept literal, like the keys above. */
const TUTORIALS_FOLDED_KEY = "psyneuview.tutorials.foldedSections";
/**
 * Automatic layout (#24). Models now open in Standard ("Like show_graph" until #607); the suite was
 * written against Layered (positions, the tutorials' screenshots), so it keeps
 * Layered unless a spec asks otherwise. A spec about the default clears the key
 * in its own `addInitScript`.
 */
const LAYOUT_DEFAULT_KEY = "psyneuview.graph.layoutDefault";
/**
 * The one-time move of show_graph choices to Standard (#913): the harness's
 * seeded keys make every test look like an existing user, so it is marked
 * done, and specs that pick show_graph's arrangement (a developer style now)
 * keep it. A spec about the move clears the key in its own `addInitScript`.
 */
const STANDARD_MIGRATED_KEY = "psyneuview.graph.standardMigrated";
/**
 * Spacing between nodes (#278). Standard's default spacing became show_graph's
 * (Medium) in #913; the suite's positions were written against Layered's
 * compact default, so it keeps Compact unless a spec asks otherwise.
 */
const LAYOUT_SPACING_KEY = "psyneuview.graph.layoutSpacing";
/**
 * Keep inputs on the bottom and outputs on top (#219). On in automatic
 * layouts by default, which moves nodes in Layered layouts the suite's
 * positions were written against, so the suite has it off unless a spec asks
 * otherwise. Like show_graph keeps the rule already (io-role-rows.spec.ts).
 * A spec about the setting sets the key in its own `addInitScript`.
 */
const IO_ROWS_KEY = "psyneuview.graph.ioRows";
/**
 * Which panels show (#189). The window now opens with the graph alone; the
 * suite was written with the code editor and the bottom panel (Inspector, Run,
 * Learn…) on screen, so it keeps them on unless a spec asks otherwise. A spec
 * about the default sets the keys in its own `addInitScript`.
 */
/**
 * How the Components panel opens (#113). It now opens as the icon strip by
 * default (#345); the suite was written with the word list showing (search
 * box, sections), so it keeps the word list unless a spec asks otherwise. A
 * spec about the default removes the key in its own `addInitScript`.
 */
const COMPONENTS_START_KEY = "psyneuview.components.start";
const LAYOUT_CODE_VISIBLE_KEY = "psyneuview_layout_code_visible";
const LAYOUT_BOTTOM_VISIBLE_KEY = "psyneuview_layout_bottom_visible";

/**
 * Start with the Open menu's catalog sections expanded.
 *
 * The menu now opens with every section folded (#1135), which is right for
 * someone opening the app and wrong for a test that just wants to reach a
 * model: a spec that clicks Open and then clicks a model label would hang on
 * a label that isn't rendered. Fifteen specs broke exactly that way.
 *
 * Seeding here rather than in each spec keeps the fold state out of tests that
 * aren't about folding, and means a new spec doesn't have to know about it.
 *
 * Two details that matter:
 *  - It writes only when the key is *unset*, so a spec that folds something
 *    and reloads still sees its own state. Unconditional seeding would
 *    overwrite on every navigation and quietly break the persistence check.
 *  - An empty array is what the app reads as "expanded everything on purpose",
 *    which is precisely the state these tests want.
 *
 * A spec that needs the real first-run default can clear the key in its own
 * `addInitScript` — those run after this one.
 */
async function expandOpenMenuSections(page: import("@playwright/test").Page) {
  await page.addInitScript((key) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, "[]");
  }, COLLAPSED_SECTIONS_KEY);
  // #1228: catalogs under development are hidden outside developer mode, and
  // specs open reference and demo models from them. Switch them on the way a
  // user can in Settings — same "only when unset" rule, so a spec about the
  // hiding clears the key in its own init script.
  await page.addInitScript(
    ([key, ids]) => {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(ids));
    },
    [SHOWN_DEV_SECTIONS_KEY, [...DEV_SECTIONS]] as const,
  );
  // #8: the Tutorials menu's sections all open, so specs that pick a
  // walkthrough from it needn't unfold one first. A spec about folding clears
  // the key in its own init script.
  await page.addInitScript((key) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, "[]");
  }, TUTORIALS_FOLDED_KEY);
  // #1310: the orientation offer is for a person's first launch, never a test's.
  await page.addInitScript((key) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, "never");
  }, ORIENTATION_OFFER_KEY);
  // #856: the show_graph tab on, and its one-time notice already seen (see above).
  await page.addInitScript(
    ([tabKey, noticeKey]) => {
      if (localStorage.getItem(tabKey) === null) localStorage.setItem(tabKey, "true");
      if (localStorage.getItem(noticeKey) === null) localStorage.setItem(noticeKey, "seen");
    },
    [SHOW_GRAPH_TAB_KEY, SHOW_GRAPH_NOTICE_KEY] as const,
  );
  // #936: the ⚙ shown, and its note already answered (see above).
  await page.addInitScript(
    ([buttonKey, noticeKey]) => {
      if (localStorage.getItem(buttonKey) === null) localStorage.setItem(buttonKey, "shown");
      if (localStorage.getItem(noticeKey) === null) localStorage.setItem(noticeKey, "seen");
    },
    [SETTINGS_BUTTON_KEY, SETTINGS_BUTTON_NOTICE_KEY] as const,
  );
  // #24: the suite's layouts are Layered unless a spec chooses (see above).
  await page.addInitScript((key) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, "layered");
  }, LAYOUT_DEFAULT_KEY);
  // #913: the move to Standard already done, and the suite's spacing (see above).
  await page.addInitScript(
    ([migratedKey, spacingKey]) => {
      if (localStorage.getItem(migratedKey) === null) localStorage.setItem(migratedKey, "1");
      if (localStorage.getItem(spacingKey) === null) localStorage.setItem(spacingKey, "compact");
    },
    [STANDARD_MIGRATED_KEY, LAYOUT_SPACING_KEY] as const,
  );
  // #219: inputs and outputs left where the layout puts them (see above).
  await page.addInitScript((key) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, "off");
  }, IO_ROWS_KEY);
  // #345: the Components panel as the word list, as the suite expects.
  await page.addInitScript((key) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, "open");
  }, COMPONENTS_START_KEY);
  // #189: the code editor and the bottom panel on, as the suite expects.
  await page.addInitScript(
    (keys) => {
      for (const key of keys) {
        if (localStorage.getItem(key) === null) localStorage.setItem(key, "true");
      }
    },
    [LAYOUT_CODE_VISIBLE_KEY, LAYOUT_BOTTOM_VISIBLE_KEY],
  );
}

/** Where the page keeps the assistant's page secret (#381); utils/pageSecret.ts. */
const PAGE_SECRET_KEY = "psyneuview.pageSecret";

/**
 * Give the page this launch's assistant secret (#381), as the Mac app's user
 * script and the printed one-time link do for real: from the harness's
 * test-only route, into sessionStorage before the page's scripts run. Without
 * it every assistant route answers 403. A spec about a page without the
 * secret removes the key in its own `addInitScript`.
 */
async function holdPageSecret(page: import("@playwright/test").Page, request: import("@playwright/test").APIRequestContext) {
  const resp = await request.get("/api/test/page-secret").catch(() => null);
  if (!resp || !resp.ok()) return;
  const { secret } = (await resp.json()) as { secret?: string };
  if (!secret) return;
  await page.addInitScript(
    ([key, value]) => {
      try {
        if (sessionStorage.getItem(key) === null) sessionStorage.setItem(key, value);
      } catch {
        // A page that refuses storage simply has no secret.
      }
    },
    [PAGE_SECRET_KEY, secret] as const,
  );
}

type Request = import("@playwright/test").APIRequestContext;

/** Empty the model copies and restart the worker, so nothing an earlier test saved is left. */
async function startClean(request: Request) {
  // 30s (vs the 20s action default) — the reset can be slow when the CI
  // backend is briefly busy, and a timeout here fails the whole test in the
  // fixture, unrelated to what it's testing (#160).
  const resp = await request.post("/api/test/reset", { timeout: 30_000 });
  if (!resp.ok()) {
    throw new Error(
      `mutatingTest beforeEach: /api/test/reset returned ${resp.status()} — ` +
        `is the backend running with PSYNEUVIEW_TEST_MODE=1?`,
    );
  }
}

/** A tutorial's spec, e2e/tutorials/…: never the model an earlier spec edited and saved (#760). */
const isTutorialSpec = (file: string) => /[\\/]e2e[\\/]tutorials[\\/]/.test(file);

export const readOnlyTest = base.extend({
  page: async ({ page, request }, use, testInfo) => {
    if (isTutorialSpec(testInfo.file)) await startClean(request);
    await expandOpenMenuSections(page);
    await holdPageSecret(page, request);
    await use(page);
  },
});

export const mutatingTest = base.extend({
  page: async ({ page, request }, use) => {
    await startClean(request);
    await expandOpenMenuSections(page);
    await holdPageSecret(page, request);
    await use(page);
  },
});

/**
 * Scheduling-condition arrows start hidden (#123). A spec about those arrows,
 * their badges or the legend that explains them shows them the way a user
 * would choose to in Settings ▸ Appearance — only when unset, so a spec that
 * hides them and reloads still sees its own choice.
 */
const SCHEDULING_ARROWS_KEY = "psyneuview.graph.schedulingArrows";
export async function showSchedulingArrows(page: import("@playwright/test").Page) {
  await page.addInitScript((key) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, "shown");
  }, SCHEDULING_ARROWS_KEY);
}

/**
 * The Cognitive Neuroscience Course is hidden from the Tutorials menu by
 * default (#136). A spec that picks a course walkthrough from the menu, or
 * checks the menu's sections, shows it the way a user would, by unticking
 * Settings ▸ Tutorials and Voice ▸ Hide the Cognitive Neuroscience Course.
 * Only when unset, so a spec that hides it and reloads keeps its choice.
 */
const HIDE_COURSE_KEY = "psyneuview.tutorials.hideCourse";
export async function showCourse(page: import("@playwright/test").Page) {
  await page.addInitScript((key) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, "off");
  }, HIDE_COURSE_KEY);
}

/**
 * The toolbar's Tutorials ▾ and Save buttons are hidden by default (#772). The
 * suite runs without them, as a person does: reach the walkthroughs with
 * `openTutorials` and save with `saveModel`. A spec about one of the buttons
 * shows it as Settings ▸ Appearance ▸ Toolbar would, only when unset.
 */
const TUTORIALS_BUTTON_KEY = "psyneuview.toolbar.tutorialsMenu";
export async function showTutorialsButton(page: import("@playwright/test").Page) {
  await page.addInitScript((key) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, "shown");
  }, TUTORIALS_BUTTON_KEY);
}
const SAVE_BUTTON_KEY = "psyneuview.toolbar.saveButton";
export async function showSaveButton(page: import("@playwright/test").Page) {
  await page.addInitScript((key) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, "always");
  }, SAVE_BUTTON_KEY);
}

/** Help ▾ ▸ Tutorials, where the walkthroughs are. */
export async function openTutorials(page: import("@playwright/test").Page) {
  if (!(await page.getByTestId("help-menu-list").isVisible())) await page.getByTestId("help-menu-button").click();
  await page.getByTestId("help-menu-tutorials").click();
  await expect(page.getByTestId("walkthrough-menu-list")).toBeVisible();
}

/** Close the walkthroughs' list and the menu it is in: Escape takes the innermost first. */
export async function closeTutorials(page: import("@playwright/test").Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("walkthrough-menu-list")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("help-menu-list")).toHaveCount(0);
}

/**
 * The model card, opened by a click on the model's name (#599). Its rows
 * include the model's side files since #606: Element names
 * (`model-card-element-names`) and Side files (`model-card-side-files`).
 */
export async function openModelCard(page: import("@playwright/test").Page) {
  const card = page.getByTestId("model-card");
  if (!(await card.isVisible().catch(() => false))) await page.getByTestId("model-title").click();
  await expect(card).toBeVisible();
  return card;
}

/** File ▸ Save: waits until there is something to save. */
export async function saveModel(page: import("@playwright/test").Page) {
  await page.getByTestId("open-menu").click();
  await page.getByTestId("file-menu-save").click();
}

/**
 * The test ids of the graph's view options that used to be More ▾ rows, by the
 * name the More menu gave them. They live in the graph toolbar's Show ▾ now
 * (#607): open it with `openGraphMenuFor(page, id)`, then click the checkbox.
 */
export const VIEW_OPTION_IDS: Record<string, string> = {
  Controller: "graph-view-option-controller",
  Learning: "graph-view-option-learning",
  CIMs: "graph-view-option-cims",
  Inactive: "graph-view-option-inactive",
};

export type Page = import("@playwright/test").Page;

/**
 * Which graph toolbar button opens the menu an option is in (#607): Show ▾,
 * Nodes ▾, Lines ▾, or a half of the layout switch.
 */
export function graphMenuButtonFor(optionTestId: string): string {
  const id = optionTestId.replace(/^graph-view-option-/, "");
  if (["controller", "learning", "cims", "inactive"].includes(id)) return "graph-show-button";
  if (["names", "elements", "types", "roles", "dims", "order", "expand-all", "collapse-all", "style-node-outlines-link", "toolbar-show-ports"].includes(id))
    return "graph-nodes-button";
  if (["edge-style", "arrows", "line-names", "bundle-edges", "scheduling-arrows"].includes(id) || (id.startsWith("style-") && id !== "style-node-outlines-link")) return "graph-lines-button";
  if (id === "direction" || id.startsWith("layout-style-option-") || id.startsWith("layout-user-style-option-") || id === "layout-style-new" || id === "layout-style-edit") return "layout-automatic-menu-button";
  if (["flip-x", "flip-y", "layout-reset", "layout-menu-tidy-io-rows", "custom-layout-new", "custom-layout-from-show-graph", "layout-save-library-layout"].includes(id)) return "layout-custom-menu-button";
  throw new Error(`no graph toolbar menu holds ${optionTestId}`);
}

/** Open the graph toolbar menu that holds `optionTestId`, if it isn't open. */
export async function openGraphMenuFor(page: Page, optionTestId: string) {
  const button = page.getByTestId(graphMenuButtonFor(optionTestId));
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
  await page.getByTestId(optionTestId).waitFor({ state: "visible" });
}

/**
 * Give the open model the automatic style `style` (#607: Automatic ▾ ▸ a
 * style; it switches to Automatic too), then close the menu.
 */
export async function pickLayoutStyle(page: Page, style: string) {
  const option = `layout-style-option-${style}`;
  await openGraphMenuFor(page, option);
  await page.getByTestId(option).click();
  await page.getByTestId("layout-automatic-menu-button").click();
}

/**
 * The layout switch as the old layout-style select was used (#607): what
 * style the model is drawn in, and picking one. `options` lists the styles
 * Automatic ▾ offers.
 */
/**
 * In Automatic, arrange in Standard (#913). EGO's own Automatic is show_graph's
 * arrangement (its shipped layout names it, the owner's choice 2); a spec about
 * Standard picks it. A Custom layout is left as it is.
 */
export async function standardIfAutomatic(page: Page) {
  const sw = page.getByTestId("layout-switch");
  if ((await sw.getAttribute("data-mode")) === "auto") await layoutStyleControl(page).selectOption("layered");
}

export function layoutStyleControl(page: Page) {
  const sw = page.getByTestId("layout-switch");
  return {
    inputValue: async () => (await sw.getAttribute("data-style")) ?? "",
    // As a select: picking the style already shown changes nothing (no switch to Automatic).
    selectOption: async (style: string) => {
      if ((await sw.getAttribute("data-style")) !== style) await pickLayoutStyle(page, style);
    },
    isEnabled: async () => (await sw.count()) > 0,
    options: async () => {
      await openGraphMenuFor(page, "layout-style-option-showgraph");
      const ids = await page
        .locator('[data-testid^="layout-style-option-"]')
        .evaluateAll((els) => els.map((e) => (e.getAttribute("data-testid") ?? "").replace("layout-style-option-", "")));
      await page.getByTestId("layout-automatic-menu-button").click();
      return ids;
    },
  };
}

/**
 * The layout switch's other half while the model is in `mode` (#607): visible
 * only in that mode, and a click switches away from it. What a click on
 * "Layout: Auto" (or "Layout: Custom") did before the switch.
 */
export function layoutSwitchFrom(page: Page, mode: "auto" | "custom") {
  return mode === "auto"
    ? page.locator('[data-testid="layout-switch"][data-mode="auto"] [data-testid="layout-switch-custom"]')
    : page.locator('[data-testid="layout-switch"][data-mode="custom"] [data-testid="layout-switch-automatic"]');
}

/** The half of the layout switch that switches away from the mode shown, as the old Layout: Auto/Custom toggle did. */
export function layoutToggle(page: Page) {
  return page.locator(
    '[data-testid="layout-switch"][data-mode="auto"] [data-testid="layout-switch-custom"], [data-testid="layout-switch"][data-mode="custom"] [data-testid="layout-switch-automatic"]',
  );
}

/** Accept the question an action asks first (Custom ▾ ▸ Rearrange…, a flip; #607) while `run` runs. */
export async function answeringOk<T>(page: Page, run: () => Promise<T>): Promise<T> {
  const ok = (d: import("@playwright/test").Dialog) => void d.accept();
  page.on("dialog", ok);
  try {
    return await run();
  } finally {
    page.off("dialog", ok);
  }
}

/** Exported so a spec about folding, or about the panels, can opt out of the seeding above. */
export {
  COLLAPSED_SECTIONS_KEY,
  SHOWN_DEV_SECTIONS_KEY,
  ORIENTATION_OFFER_KEY,
  SHOW_GRAPH_TAB_KEY,
  SHOW_GRAPH_NOTICE_KEY,
  SETTINGS_BUTTON_KEY,
  SETTINGS_BUTTON_NOTICE_KEY,
  TUTORIALS_FOLDED_KEY,
  LAYOUT_CODE_VISIBLE_KEY,
  LAYOUT_BOTTOM_VISIBLE_KEY,
};

/**
 * Fold the Components panel to its icon strip, if it's open.
 *
 * The suite opens the panel in full (260px), which takes room from the
 * canvas, so depending on how the loaded layout zooms the graph a node a test
 * wants to click can sit by the panel (#160). The panel is never hidden now
 * (#553): folded, it is the 48px strip, with its tab on its edge, as a person
 * would fold it.
 *
 * Call this in any spec that clicks canvas nodes and doesn't need the palette.
 */
export async function closePalette(page: import("@playwright/test").Page) {
  const palette = page.getByTestId("palette-sidebar");
  const fold = palette.getByTestId("palette-fold");
  if (!(await fold.isVisible().catch(() => false))) return;
  await fold.click();
  await expect(palette.getByTestId("palette-strip-expand")).toBeVisible({ timeout: 5000 });
  await expect.poll(async () => (await palette.boundingBox())?.width ?? 0, { timeout: 5000 }).toBe(48);
}

/**
 * Locate a canvas node by the name the model gives it.
 *
 * React Flow sets `data-id` from the node id, but an id can pick up a
 * session-counter suffix once several models have loaded in one run
 * ("STATE-7", "input_node-10"). So match the exact name **or** name + "-<n>" —
 * deliberately not a bare `^=` prefix, which would also catch a sibling like
 * "LC_objective" when you asked for "LC".
 *
 * This pattern was written correctly in two specs and loosely in two others;
 * it lives here now so there is one answer to "how do I address a node".
 */
export function canvasNode(page: import("@playwright/test").Page, name: string) {
  return page.locator(
    `.react-flow__node[data-id="${name}"], .react-flow__node[data-id^="${name}-"]`,
  );
}

/**
 * Fit the graph into the canvas, and wait for the transform to settle.
 */
export async function fitGraph(page: import("@playwright/test").Page) {
  const fitView = page.locator(".react-flow__controls-fitview");
  await expect(fitView).toBeVisible({ timeout: 10_000 });
  await fitView.click();
  await page.waitForTimeout(300);
}

/**
 * Select a canvas node — with the two guards #999 taught us to need.
 *
 * Clicking a React Flow node is geometry-dependent in ways that bite only on
 * some runners, which is why #999 read as a flake for three weeks:
 *
 *  1. **The palette overlays the canvas.** It can sit on top of the target,
 *     which stays "visible, enabled and stable" while the palette swallows
 *     every pointer event, burning the full actionTimeout (#160).
 *  2. **A node outside the viewport keeps its bounding box.** React Flow clips
 *     it visually, but Playwright still judges it visible and aims at a point
 *     the graph toolbar owns — the click is then intercepted by "Reset Custom
 *     Layout" until the action times out. Fitting first is what a user would
 *     do, and it makes the target depend on the graph rather than on how tall
 *     the results panel happens to be.
 *
 * The visibility assertion runs first so a missing node fails with "never
 * rendered" instead of a bare click timeout. If the click is intercepted
 * anyway, Playwright's call log names the intercepting element — read the
 * uploaded CI artifact, not just the Actions summary line.
 */
export async function clickCanvasNode(page: import("@playwright/test").Page, name: string) {
  const node = canvasNode(page, name).first();
  await expect(node, `canvas node "${name}" never rendered`).toBeVisible({ timeout: 30_000 });
  await closePalette(page);
  await fitGraph(page);
  await node.click();
  return node;
}

export { expect };

/**
 * Open the Execution tab (#868), which took the place of the Run, Learn and
 * Run State tabs, and unfold the sections asked for: Inputs unless told
 * otherwise. A section a model doesn't show (no model loaded yet) is skipped.
 */
export async function openExecution(
  page: import("@playwright/test").Page,
  ...sections: ("inputs" | "learning" | "run-state")[]
) {
  await page.getByTestId("tab-execution").click();
  for (const s of sections.length ? sections : (["inputs"] as const)) {
    const fold = page.getByTestId(`fold-execution.${s}`);
    await fold.waitFor({ timeout: 5000 }).catch(() => {});
    if ((await fold.count()) === 0) continue;
    if ((await fold.getAttribute("aria-expanded")) !== "true") await fold.click();
    await expect(fold).toHaveAttribute("aria-expanded", "true");
  }
}
