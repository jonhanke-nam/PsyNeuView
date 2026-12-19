/**
 * The CI half of "one list, two runners" (#1181).
 *
 * Walks a walkthrough the way a learner would: read the step, check the app is
 * asking for what the step says, do the thing, check the app agrees it is
 * done. The in-app overlay reads the same file.
 *
 * That shared file is the point. A spec that re-describes the walkthrough in
 * its own words is a second copy, and a second copy drifts — the doc says one
 * thing, the app does another, and nothing notices. Here, changing a step's
 * wording changes what this asserts, automatically.
 *
 * It reads the YAML from disk rather than importing the app's parser: this
 * suite drives the built app from outside and does not compile app modules
 * into itself. The file is data, so both can have it without sharing code.
 */
import { expect, type Page } from "@playwright/test";
import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import yaml from "js-yaml";

import { canvasNode, clickCanvasNode, fitGraph, openExecution } from "./test-base";
import { tip } from "./tip";

export interface TourStep {
  id: string;
  anchor: { node?: string; testid?: string };
  instruct: string;
  /** The caption, read aloud when narration is on (#1310). */
  say?: string;
  /** The pointer glides to the anchor before the instruction shows (#1310). */
  pointer?: boolean;
  /** The button that opens the menu the anchor is in; the app reopens it (#170). */
  within?: string;
  done: {
    selectedNode?: string;
    nodeExists?: string;
    trialsAtLeast?: number;
    runsAtLeast?: number;
    paramEquals?: { node: string; param: string; value: string };
    lastRunInputs?: Record<string, Array<number | number[]>>;
    functionIs?: { node: string; type: string };
    lastTraining?: {
      targets?: Record<string, Array<number | number[]>>;
      inputs?: Record<string, Array<number | number[]>>;
      epochsAtLeast?: number;
    };
    visible?: string;
    hidden?: string;
    next?: true;
    traceStepAtLeast?: number;
    fileNamed?: string;
    inputShape?: { node: string; shape: number[] };
    projectionExists?: { sender: string; receiver: string };
    above?: { node: string; over: string[] };
  };
  act?: {
    selectNode?: string;
    addFromPalette?: string;
    runModel?: boolean;
    newModel?: string;
    openModel?: string;
    setParameter?: { node: string; param: string; value: string };
    setTrialInputs?: Record<string, Array<number | number[]>>;
    setFunction?: { node: string; type: string };
    train?: {
      inputs: Record<string, Array<number | number[]>>;
      /** Left out for a model that learns without targets (Hebbian, #48). */
      targets?: Record<string, Array<number | number[]>>;
      epochs: number;
    };
    pickSet?: { tab: "run" | "learn"; name: string };
    click?: string;
    next?: true;
    pressKey?: string;
    undo?: true;
    redo?: true;
    replaceInCode?: { find: string; replace: string };
    setInputShape?: { node: string; shape: number[] };
    connect?: { sender: string; receiver: string };
    renameNode?: { node: string; name: string };
  };
}

export interface Walkthrough {
  id: string;
  title: string;
  model?: string;
  orientation?: number;
  docs?: string | string[];
  developerMode?: boolean;
  minutes?: number;
  steps: TourStep[];
}

const WALKTHROUGH_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../src/walkthroughs",
);

export function loadWalkthrough(id: string): Walkthrough {
  const text = readFileSync(path.join(WALKTHROUGH_DIR, `${id}.yaml`), "utf8");
  return yaml.load(text) as Walkthrough;
}

/**
 * #717: a component placed from the palette stays picked up (#696), and a
 * click on it again keeps it picked, so the driver presses Esc after placing
 * only where the step tells the learner to ("press Esc"), as they would.
 */
async function putDownIfTold(page: Page, step: TourStep): Promise<void> {
  if (!/\bpress Esc\b/i.test(step.instruct)) return;
  if (await page.locator('[data-testid="palette-item"][data-armed="true"]').count()) await page.keyboard.press("Escape");
}

/**
 * Perform the learner's part of a step.
 *
 * An unknown or missing action throws rather than passing: a step the driver
 * cannot act on would otherwise hang until the step's own timeout and report
 * as a vague failure, when the real problem is a walkthrough asking for
 * something CI has never been taught to do.
 */
async function act(page: Page, step: TourStep, untilDone: (timeout: number) => Promise<void>): Promise<void> {
  // The orientation's verbs (#1310): plain UI actions on stable test ids.
  if (step.act?.click) {
    // The first, as the walkthrough's ring goes round the first: a red sign's
    // fix shows in the node's note and in the model's (#770). A button that
    // asks first (Custom ▾ ▸ Rearrange…, #607) is answered OK, as the learner
    // would; Playwright would otherwise answer Cancel.
    const ok = (d: import("@playwright/test").Dialog) => void d.accept();
    page.on("dialog", ok);
    try {
      await page.getByTestId(step.act.click).first().click();
      await untilDone(30_000);
    } finally {
      page.off("dialog", ok);
    }
    return;
  }
  if (step.act?.next) {
    await page.getByTestId("tour-next").click();
    return;
  }
  if (step.act?.pressKey) {
    await page.keyboard.press(step.act.pressKey);
    return;
  }
  if (step.act?.undo) {
    await page.getByTestId("undo-button").click();
    return;
  }
  if (step.act?.redo) {
    await page.getByTestId("redo-button").click();
    return;
  }
  if (step.act?.replaceInCode) {
    // What a learner does: select the text in the editor and type over it.
    // The walkthrough names only the fragment it changes, not the file.
    const { find, replace } = step.act.replaceInCode;
    const editor = page.locator(".cm-content").first();
    await expect(editor).toBeVisible();
    const continues = Boolean(step.act.pickSet || step.act.runModel);
    // The app runs an edited buffer from a preview copy it writes after the
    // edit. Running before that lands would run the code as it was (#49).
    const previewed = continues
      ? page.waitForResponse(
          (r) => r.url().includes("/api/model/preview") && r.request().method() === "POST",
          { timeout: 30_000 },
        )
      : null;
    // Find the fragment in the editor's own text, which CodeMirror keeps on
    // its view, reached through the content element. Not the rendered text:
    // CodeMirror draws only the lines near the view, and its innerText gives
    // a blank line twice, so retyping the whole file from it doubled every
    // blank line in the Hopfield demo (#49).
    const found = await editor.evaluate((el, fragment) => {
      type View = {
        state: { doc: { toString(): string } };
        dispatch(tr: { selection: { anchor: number; head: number }; scrollIntoView: boolean }): void;
        focus(): void;
      };
      const view = (el as unknown as { cmTile?: { root?: { view?: View } } }).cmTile?.root?.view;
      if (!view) return "no-view";
      const at = view.state.doc.toString().indexOf(fragment);
      if (at < 0) return "missing";
      view.focus();
      view.dispatch({ selection: { anchor: at, head: at + fragment.length }, scrollIntoView: true });
      return "selected";
    }, find);
    if (found === "no-view") {
      throw new Error(`walkthrough step "${step.id}": can't read the code editor's text (has CodeMirror moved its view?)`);
    }
    if (found === "missing") throw new Error(`walkthrough step "${step.id}": "${find}" is not in the editor`);
    await page.keyboard.insertText(replace);
    if (!previewed) return;
    await previewed;
    await expect(page.getByTestId("status-bar")).toHaveCount(0, { timeout: 30_000 });
  }
  if (step.act?.openModel) {
    // As a button, by exact name. Plain text would also match the step's own
    // instruction whenever it names the model, as "Open the Bistable
    // Attractor demo" does.
    const item = page.getByRole("button", { name: step.act.openModel, exact: true });
    await showInOpenMenu(page, item);
    await item.click();
    // Wait for the step to read as done (its model's node is there), on the
    // budget of a load from a cold sandbox on a loaded machine: the step's
    // usual check allows less, which a big model (EGO: a nested
    // EMComposition) can exceed on a CI runner (#55). Not the status bar
    // alone: looked at straight after the click, it can still be empty
    // because the load hasn't started yet, which read as "loaded" (#487).
    await untilDone(90_000);
    await expect(page.getByTestId("status-bar")).toHaveCount(0, { timeout: 30_000 });
    return;
  }
  if (step.act?.newModel) {
    // File ▸ New Model…, a row of the File menu itself, not of File ▸ Open (#712).
    const item = page.getByTestId("open-menu-new-model");
    await expect(async () => {
      if (!(await page.getByTestId("open-menu-list").isVisible())) {
        await page.getByTestId("open-menu").click({ timeout: 5_000 });
      }
      await expect(item).toBeVisible({ timeout: 3_000 });
    }, "the File menu should show New Model…").toPass({ intervals: [500, 1_000], timeout: 30_000 });
    await item.click();
    const name = page.locator('input[placeholder="my_model"]');
    await expect(name).toBeVisible();
    await name.fill(step.act.newModel);
    await name.press("Enter");
    return;
  }
  if (step.act?.addFromPalette) {
    const type = step.act.addFromPalette;
    const palette = page.getByTestId("palette-sidebar");
    await palette.getByPlaceholder("Search components…").fill(type);
    // By type, not visible text: the palette shows a short display label
    // ("Transfer"), and the exact type keeps "TransferMechanism" off
    // "RecurrentTransferMechanism", which the same search also returns.
    const item = palette.locator(`[data-testid="palette-item"][data-type="${type}"]`).first();
    await item.click();
    // #252: then a click on the graph says where it goes.
    await clickEmptyCanvas(page);
    // #696 keeps the component picked up for more, and a click on it again
    // keeps it picked (#717), so the next step can pick it again without Esc.
    // Esc only where the learner is told to press it.
    await putDownIfTold(page, step);
    return;
  }
  if (step.act?.selectNode) {
    await clickNodeOrProjection(page, step.act.selectNode);
    return;
  }
  if (step.act?.setParameter) {
    const { node, param, value } = step.act.setParameter;
    // Select the node first: the Inspector shows one node's parameters at a
    // time, so there is nothing to type into until it is selected.
    const isProjection = await clickNodeOrProjection(page, node);
    await page.getByTestId("tab-inspector").click();
    // A projection's Inspector shows `matrix` twice, under its function and
    // under "Projection Parameters"; only the second edits the code (#45).
    const scope = isProjection ? page.getByTestId("projection-params") : page;
    const field = scope.getByTestId(`param-${param}`);
    await expect(field, `no "${param}" parameter on "${node}"`).toBeVisible({ timeout: 10_000 });
    // Click first, then fill, then Enter — the same order the live-editing
    // tutorial uses. The row commits from React state on Enter, so the input
    // has to be focused and the change flushed before the key lands.
    await field.click();
    await field.fill(value);
    // Committing rewrites the source and reloads the model. Wait for that
    // round trip, not just for the field to show the value (it does at once):
    // a reload landing after the next step has started used to reset what
    // that step had just set up (#57).
    const committed = page.waitForResponse(
      (r) => r.url().includes("/api/model/update-param") && r.request().method() === "POST",
      { timeout: 30_000 },
    );
    await field.press("Enter");
    await committed;
    await expect(field).toHaveValue(value, { timeout: 10_000 });
    await expect(page.getByTestId("status-bar")).toHaveCount(0, { timeout: 30_000 });
    return;
  }
  if (step.act?.setInputShape) {
    const { node, shape } = step.act.setInputShape;
    // The Inspector's Size, with the ports: the one place a mechanism's size
    // is edited (#9, #699). Select the node first, as setParameter does.
    await clickNodeOrProjection(page, node);
    await page.getByTestId("tab-inspector").click();
    const field = page.getByTestId("inspector-size");
    await expect(field, `no Size field on "${node}"`).toBeVisible({ timeout: 10_000 });
    // One input: its size, as the field shows it ("2"); several: one each.
    const value = shape.length === 1 ? String(shape[0]) : `[${shape.join(", ")}]`;
    await field.click();
    await field.fill(value);
    // Enter blurs the field, which commits: the source is rewritten and the
    // model reloaded. Wait for that round trip, as setParameter does (#57).
    const committed = page.waitForResponse(
      (r) => r.url().includes("/api/model/structural-change") && r.request().method() === "POST",
      { timeout: 30_000 },
    );
    await field.press("Enter");
    await committed;
    await expect(page.getByTestId("status-bar")).toHaveCount(0, { timeout: 30_000 });
    await expect(field).toHaveValue(value, { timeout: 10_000 });
    return;
  }
  if (step.act?.renameNode) {
    const { node, name } = step.act.renameNode;
    // The Inspector's header (#612, #699): click the name, type, Enter.
    await clickCanvasNode(page, node);
    await page.getByTestId("tab-inspector").click();
    await page.locator(tip("Click to rename")).first().click();
    const field = page.locator("input:focus");
    await expect(field, `no rename field for "${node}"`).toBeVisible({ timeout: 10_000 });
    await field.fill(name);
    const renamed = page.waitForResponse(
      (r) => r.url().includes("/api/model/rename-node") && r.request().method() === "POST",
      { timeout: 30_000 },
    );
    await field.press("Enter");
    await renamed;
    await expect(page.getByTestId("status-bar")).toHaveCount(0, { timeout: 30_000 });
    return;
  }
  if (step.act?.connect) {
    const { sender, receiver } = step.act.connect;
    // What a learner does with the app's default floating ports, where the
    // fixed port dots are hidden (#311): pick a MappingProjection up in the
    // Components panel, then click the sender and the receiver, in the
    // default order (#618, Settings ▸ General ▸ Connecting with a projection).
    await fitGraph(page);
    const palette = page.getByTestId("palette-sidebar");
    // Folded to the icon strip (#553): open it from its edge tab.
    const open = palette.getByTestId("palette-strip-expand");
    if (await open.isVisible()) await open.click();
    await expect(palette.getByTestId("palette-fold")).toBeVisible();
    await palette.getByPlaceholder("Search components…").fill("MappingProjection");
    const item = palette.locator('[data-testid="palette-item"][data-type="MappingProjection"]').first();
    await item.click();
    await expect(page.getByText("Click the node that sends this projection")).toBeVisible({ timeout: 10_000 });
    await clickCanvasNode(page, sender);
    await expect(page.getByText("Now click the node that receives this projection")).toBeVisible({ timeout: 10_000 });
    const created = page.waitForResponse(
      (r) => r.url().includes("/api/model/structural-change") && r.request().method() === "POST",
      { timeout: 30_000 },
    );
    await clickCanvasNode(page, receiver);
    await created;
    await expect(page.getByTestId("status-bar")).toHaveCount(0, { timeout: 30_000 });
    // #696 keeps the projection ready for the next pair; put it down only
    // where the learner is told to (#704, #717).
    await putDownIfTold(page, step);
    return;
  }
  if (step.act?.pickSet) {
    const { tab, name } = step.act.pickSet;
    // #868: both in the Execution tab, under Inputs or Learning.
    await openExecution(page, tab === "run" ? "inputs" : "learning");
    const menu = page.getByTestId(tab === "run" ? "run-input-set" : "learn-training-set");
    await expect(menu, `no "From" menu in the ${tab} tab`).toBeVisible({ timeout: 10_000 });
    await menu.selectOption(name);
    if (tab === "learn") {
      await page.getByTestId("execution-learn").click();
      // As with train: wait on the step's own check, not the final-loss line.
      await untilDone(120_000);
      return;
    }
    if (!step.act.runModel) return;
  }
  if (step.act?.train) {
    const { inputs, targets = {}, epochs } = step.act.train;
    await openExecution(page, "learning");
    // The trial count first: it reshapes every grid. Every node's list has the
    // same length, since a training set is one list of trials. A model with no
    // targets (Hebbian) takes it from its inputs.
    const trials = (Object.values(targets)[0] ?? Object.values(inputs)[0])?.length ?? 1;
    await page.getByTestId("learn-trials").fill(String(trials));
    const cellId = (kind: string, node: string, t: number, i: number) => {
      const escaped = node.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`^learn-${kind}-${escaped}(-\\d+)?-${t}-${i}$`);
    };
    for (const [kind, sets] of [["input", inputs], ["output", targets]] as const) {
      for (const [node, rows] of Object.entries(sets)) {
        for (const [t, row] of rows.entries()) {
          const values = Array.isArray(row) ? row : [row];
          for (const [i, v] of values.entries()) {
            await page.getByTestId(cellId(kind, node, t, i)).fill(String(v));
          }
        }
      }
    }
    await page.getByTestId("learn-epochs").fill(String(epochs));
    await page.getByTestId("execution-learn").click();
    // Wait on the step's own check, not the "final loss … after N epochs"
    // line: on a second training that line is still showing from the first.
    // The check passes only once *these* targets have finished training.
    // Generous, because training is the slowest thing a walkthrough does.
    // "✓ Done." or past it: the beat can end between two looks (#487).
    await untilDone(120_000);
    return;
  }
  if (step.act?.setFunction) {
    const { node, type } = step.act.setFunction;
    await clickCanvasNode(page, node);
    await page.getByTestId("tab-inspector").click();
    // The Inspector's function-class dropdown, by its title: the one select
    // there whose job is exactly this.
    const picker = page.locator(tip(/^Change function class/));
    await expect(picker, `no function-class dropdown for "${node}"`).toBeVisible({ timeout: 10_000 });
    await picker.selectOption(type);
    // Switching rewrites the source and reloads the model; the step's `done`
    // reads the reloaded node, so wait for the dropdown to show the new class.
    await expect(page.locator(tip(/^Change function class/))).toHaveValue(type, { timeout: 30_000 });
    return;
  }
  if (step.act?.setTrialInputs) {
    // Through each node's Paste CSV box, one line per trial: what a learner
    // would do for ten trials rather than editing twenty cells. Pasting one
    // node's rows sets the shared trial count and zero-pads the others, so
    // filling the nodes in turn gives the right grid.
    await openExecution(page);
    // Paste CSV is on each node's card, which the by-node arrangement shows
    // (#331 made by trial the default).
    const byNode = page.getByTestId("run-grouping").getByRole("button", { name: "By node" });
    if ((await byNode.getAttribute("aria-pressed")) !== "true") await byNode.click();
    for (const [node, trials] of Object.entries(step.act.setTrialInputs)) {
      // The card's id carries the node's model name; a long session can add
      // a "-<n>" suffix, matched the same way the canvas helpers do.
      const escaped = node.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const card = page.getByTestId(new RegExp(`^run-input-${escaped}(-\\d+)?$`));
      await expect(card, `no Run-panel input for "${node}"`).toBeVisible({ timeout: 10_000 });
      // Paste CSV is a <details> toggle and stays open after Apply, so a
      // second visit (the next step) must not click it shut again.
      const box = card.locator("textarea");
      // Open it unless it is open, as one retrying condition: a look taken
      // while the card was still drawing read "closed", and the click then
      // shut a box that was open (#487).
      await expect(async () => {
        if (!(await box.isVisible())) await card.getByText("Paste CSV").click({ timeout: 2_000 });
        await expect(box).toBeVisible({ timeout: 1_000 });
      }, `no Paste CSV box for "${node}"`).toPass({ intervals: [250, 500, 1_000], timeout: 15_000 });
      const csv = trials.map((t) => (Array.isArray(t) ? t.join(", ") : String(t))).join("\n");
      await box.fill(csv);
      await card.getByRole("button", { name: "Apply to cells" }).click();
    }
    // Setting inputs is only half a step: its `done` judges a completed run.
    if (!step.act.runModel) return;
  }
  if (step.act?.runModel) {
    await openExecution(page);
    // The step's own `done` is what decides completion; this only keeps the
    // driver from racing ahead while the backend is still executing. Wait
    // for this run's answer, then its results: a second run's click found
    // the first run's "Results (1 trial)" still on screen and went on while
    // the run was going (#487). The backend gives a run 300 s.
    const ran = page.waitForResponse(
      (r) => r.url().includes("/api/model/run") && r.request().method() === "POST",
      { timeout: 300_000 },
    );
    await page.getByTestId("run-panel").getByTestId("execution-run").click();
    await ran;
    await expect(
      page.getByTestId("run-panel").getByText(/Results \(\d+ trials?\)/),
    ).toBeVisible({ timeout: 60_000 });
    return;
  }
  throw new Error(
    `walkthrough step "${step.id}" has no action this driver understands — ` +
      `add a verb to tourDriver.act(), or give the step an \`act:\``,
  );
}

/**
 * What the bar shows for an instruction. A `{key:<shortcut id>}` in it reads
 * as that shortcut's key, this platform's way (#409): ⌘Z on a Mac, Ctrl+Z on
 * Linux CI. The driver does not import the app's registry (see the top of
 * this file), so a key there matches any key name; which key it names is
 * checked by src/shortcuts/keyLabels.test.ts.
 */
export function shownInstruction(instruct: string): string | RegExp {
  if (!/\{key:[\w.]+\}/.test(instruct)) return instruct;
  const parts = instruct.split(/\s+/).join(" ").split(/\{key:[\w.]+\}/);
  const literal = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${parts.map(literal).join("\\S+")}$`);
}

/** shownInstruction as a pattern without anchors, to put inside a larger one. */
export function shownInstructionPattern(instruct: string): string {
  const shown = shownInstruction(instruct);
  if (shown instanceof RegExp) return shown.source.replace(/^\^/, "").replace(/\$$/, "");
  return shown.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Open File ▸ Open until `item` in it shows, as one retrying condition. The
 * File button toggles, and an earlier step can leave the menu open (or the
 * walkthrough reopen it, #170), so "open unless open" taken as a look and
 * then a click could shut it instead. The catalogs are one level in, in the
 * Open submenu (#712), whose row opens it on a click and never closes it.
 */
async function showInOpenMenu(page: Page, item: ReturnType<Page["getByRole"]>): Promise<void> {
  await expect(async () => {
    if (!(await page.getByTestId("open-menu-list").isVisible())) {
      await page.getByTestId("open-menu").click({ timeout: 5_000 });
    }
    if (!(await page.getByTestId("file-menu-open-list").isVisible())) {
      await page.getByTestId("file-menu-open").click({ timeout: 5_000 });
    }
    await expect(item).toBeVisible({ timeout: 3_000 });
  }, "File ▸ Open should show the entry to pick").toPass({ intervals: [500, 1_000], timeout: 30_000 });
}

/**
 * Click a canvas node by name, or a projection's arrow when no node has that
 * name (#45): a lesson about a weight matrix selects the projection. Returns
 * whether it was a projection.
 */
async function clickNodeOrProjection(page: Page, name: string): Promise<boolean> {
  const edge = page.getByTestId(`rf__edge-${name}`);
  if ((await edge.count()) > 0) {
    // The arrow is a thin path; React Flow widens its hit area, but the
    // group itself can report as covered by the label, so click through.
    await edge.first().click({ force: true });
    return true;
  }
  await clickCanvasNode(page, name);
  return false;
}

// --- Reading the bar, and telling a slow page from a broken step (#487) -----
//
// Four one-off walkthrough failures turned out to share a shape: the check
// read the bar in two moves (count it, then read its text; see the step's
// words, then the next step's) and the page moved on in between, or the page
// stopped drawing for tens of seconds on a loaded machine and the check
// reported the step as broken. So every check here reads the bar once, in one
// call inside the page, and retries that read as a whole; and a check that
// still fails says whether the page had stopped responding.

/** The walkthrough bar as one reading: which step it is on, and its words. */
export interface BarReading {
  /** 1-based step number, or "complete" once the last step is done. */
  step: number | "complete";
  /** The instruction as shown, whitespace collapsed. */
  text: string;
  /** Done and waiting for Next (#569): the words stay the step's own. */
  done: boolean;
}

/**
 * Read the bar in a single call inside the page, which never waits for an
 * element: null when there is no bar (the walkthrough has ended). The step
 * number and the words come from the same moment, so a step that moves on
 * mid-read can't pair one step's number with the next one's words.
 */
export async function readBar(page: Page): Promise<BarReading | null> {
  const reading = await page.evaluate(() => {
    const bar = document.querySelector('[data-testid="tour-bar"]');
    if (!bar) return null;
    const words = bar.querySelector('[data-testid="tour-instruction"]');
    return { step: bar.getAttribute("data-step") ?? "", text: words?.textContent ?? "", done: bar.getAttribute("data-done") === "true" };
  });
  lastHeard.set(page, Date.now());
  if (!reading) return null;
  const step = reading.step === "complete" ? "complete" : Number(reading.step);
  return { step, text: reading.text.replace(/\s+/g, " ").trim(), done: reading.done };
}

const DONE = "✓ Done.";

/** Whether the bar's words are this step's instruction, as the bar shows it. */
function showsInstruction(text: string, instruct: string): boolean {
  const shown = shownInstruction(instruct);
  return shown instanceof RegExp ? shown.test(text) : text === shown.replace(/\s+/g, " ").trim();
}

/** A pause in the page's own clock longer than this is worth reporting. */
const STALL_REPORT_MS = 5_000;

/** The last time each page answered the driver, for when it stops answering. */
const lastHeard = new WeakMap<Page, number>();

/**
 * Start the page's heartbeat: a timer that notes every gap between its ticks
 * longer than a second. A gap is time the page ran nothing at all, whether
 * the app was busy or the machine was. Kept in the page, so it is still there
 * to read once the page answers again.
 */
async function startHeartbeat(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __pnvHeartbeat?: { last: number; stalls: { end: number; ms: number }[] } };
    if (w.__pnvHeartbeat) return;
    const beat = { last: Date.now(), stalls: [] as { end: number; ms: number }[] };
    w.__pnvHeartbeat = beat;
    setInterval(() => {
      const now = Date.now();
      if (now - beat.last > 1_000) {
        beat.stalls.push({ end: now, ms: now - beat.last });
        if (beat.stalls.length > 200) beat.stalls.shift();
      }
      beat.last = now;
    }, 100);
  });
  lastHeard.set(page, Date.now());
}

/**
 * How long the page stopped responding since `since` (ms since the epoch):
 * the longest gap in its heartbeat, or, when it does not answer within a few
 * seconds, how long since it last did. `ongoing` is true for the second.
 */
export async function pageStall(page: Page, since: number): Promise<{ ms: number; ongoing: boolean }> {
  const answer = await Promise.race([
    page
      .evaluate((from) => {
        const w = window as unknown as { __pnvHeartbeat?: { last: number; stalls: { end: number; ms: number }[] } };
        const beat = w.__pnvHeartbeat;
        if (!beat) return { ms: 0 };
        const now = Date.now();
        const gaps = beat.stalls.filter((s) => s.end >= from).map((s) => s.ms);
        return { ms: Math.max(0, now - beat.last, ...gaps) };
      }, since)
      .catch(() => ({ ms: 0 })),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 3_000)),
  ]);
  if (answer) {
    lastHeard.set(page, Date.now());
    return { ms: answer.ms, ongoing: false };
  }
  return { ms: Date.now() - (lastHeard.get(page) ?? since), ongoing: true };
}

/**
 * The error to report for a step whose check or action failed. When the page
 * stopped responding long enough to explain it, say so first ("the page
 * stopped responding for 40 s"), and whether the step had already moved on:
 * that is a loaded machine, or an app that froze, not a step that no longer
 * matches the app. Otherwise the original error, with where the bar was.
 */
async function explain(
  page: Page,
  walkthrough: Walkthrough,
  index: number,
  during: string,
  error: unknown,
  since: number,
): Promise<Error> {
  const original = error instanceof Error ? error : new Error(String(error));
  const step = walkthrough.steps[index];
  const stall = await pageStall(page, since);
  const bar = stall.ongoing
    ? undefined
    : await Promise.race([
        readBar(page).catch(() => undefined),
        new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 3_000)),
      ]);
  const where =
    bar === undefined
      ? "the bar could not be read"
      : bar === null
        ? "the walkthrough bar has gone"
        : `the bar is on step ${bar.step} of ${walkthrough.steps.length}, showing "${bar.text.slice(0, 80)}"`;
  const advanced = bar === null || (bar !== undefined && (bar.step === "complete" || bar.step > index + 1));
  let message: string;
  if (stall.ms >= STALL_REPORT_MS) {
    const seconds = Math.round(stall.ms / 1000);
    message =
      `walkthrough step "${step.id}" (${index + 1} of ${walkthrough.steps.length}), ${during}: ` +
      `the page stopped responding for ${seconds} s${stall.ongoing ? " and has not answered since" : ""}` +
      `${advanced ? ", after the step had already advanced" : ""}. ` +
      `That is the page or the machine stalling, not the step failing to match the app; ${where}.\n\n` +
      original.message;
  } else {
    message = `${original.message}\n\nWalkthrough step "${step.id}" (${index + 1} of ${walkthrough.steps.length}), ${during}; ${where}.`;
  }
  const explained = new Error(message);
  explained.stack = `${message}\n${(original.stack ?? "").split("\n").filter((l) => /^\s+at /.test(l)).join("\n")}`;
  return explained;
}

/**
 * Wait until the bar reads as `wanted` says, as one retrying condition over
 * single readings. A page that doesn't answer a reading counts as "not yet".
 */
async function waitForBar(
  page: Page,
  wanted: (bar: BarReading | null) => boolean,
  message: string,
  timeout: number,
): Promise<void> {
  let last: BarReading | null | undefined;
  try {
    await expect
      .poll(
        async () => {
          last = await Promise.race([
            readBar(page).catch(() => undefined),
            new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 5_000)),
          ]);
          return last !== undefined && wanted(last);
        },
        { message, timeout },
      )
      .toBe(true);
  } catch (error) {
    const seen =
      last === undefined ? "no answer from the page" : last === null ? "no bar" : `step ${last.step}, "${last.text.slice(0, 80)}"`;
    if (error instanceof Error) error.message = `${error.message}\n\nLast seen: ${seen}.`;
    throw error;
  }
}

/**
 * How long a step may take to read as done once its action has come back. The
 * action already waited for the backend; what is left is the bar's own beat
 * (1.2 s) and drawing, which a loaded machine can stretch a long way.
 */
const COMPLETE_TIMEOUT = 30_000;

/** How long the next step may take to appear after the last one was done. */
const SHOWN_TIMEOUT = 30_000;

/**
 * The walkthrough has finished: its bar has gone. The last step's "✓ Done."
 * shows for 1.2 s and "✓ Walkthrough complete." for 0.9 s before it goes, and
 * a loaded machine stretches both, so this waits as long as a step's check.
 */
export async function waitForWalkthroughEnd(page: Page, timeout = COMPLETE_TIMEOUT): Promise<void> {
  const since = Date.now();
  try {
    await waitForBar(page, (bar) => bar === null, "the walkthrough should end and its bar go away", timeout);
  } catch (error) {
    const stall = await pageStall(page, since);
    if (stall.ms < STALL_REPORT_MS) throw error;
    const original = error instanceof Error ? error : new Error(String(error));
    throw new Error(
      `the walkthrough's bar was still there after its last step: the page stopped responding for ` +
        `${Math.round(stall.ms / 1000)} s${stall.ongoing ? " and has not answered since" : ""}.\n\n${original.message}`,
    );
  }
}

/**
 * Wait for a model to show `node` on the canvas after an open, or say why it
 * didn't: the app's failed-open banner, with its message, rather than a node
 * that never turned up. Its budget covers a cold sandbox on a loaded machine.
 */
export async function waitForModelOpen(page: Page, node: string, timeout = 90_000): Promise<void> {
  const shown = canvasNode(page, node);
  const failed = page.getByTestId("failed-open-banner");
  await expect(shown.or(failed).first()).toBeVisible({ timeout });
  if (await failed.isVisible()) {
    const why = (await failed.allInnerTexts()).join(" ").replace(/\s+/g, " ").trim();
    throw new Error(`the model didn't open (looking for "${node}"): ${why}`);
  }
}

/**
 * Walk every step: assert what is shown, act, assert completion.
 *
 * `onStep` runs while the step is still displayed — the hook the tutorial
 * specs use to capture their screenshots, so the docs show the real thing.
 */
export async function runWalkthrough(
  page: Page,
  walkthrough: Walkthrough,
  onStep?: (step: TourStep, index: number) => Promise<void>,
): Promise<void> {
  await startHeartbeat(page);
  const steps = walkthrough.steps;
  for (const [index, step] of steps.entries()) {
    let since = Date.now();
    let during = "waiting for it to show";
    try {
      // This step's number and its words, read together. The words alone
      // can't tell the previous step's lingering "✓ Done." from this step's,
      // and a check on the words only failed as "this step was done the
      // moment it opened" when the previous step's beat had simply not ended
      // yet on a slow page (#487).
      await waitForBar(
        page,
        (bar) => bar !== null && bar.step === index + 1 && showsInstruction(bar.text, step.instruct),
        `step "${step.id}" (${index + 1} of ${steps.length}) should be showing its instruction`,
        SHOWN_TIMEOUT,
      );

      // When the step's node is off-screen the app offers to fit the graph, and
      // a learner would take it. A zoom saved with the model by an earlier test
      // (the demo walkthrough zooms in to check the ring scales) otherwise leaves
      // the node off-screen and the ring undrawn, and the step fails for a
      // reason no learner hits.
      //
      // One retrying condition, not "is Fit showing? then click it": Fit can
      // go away between the look and the click (the graph refits itself), and
      // the click then waited out its whole timeout on nothing.
      during = "finding its ring";
      since = Date.now();
      const fit = page.getByTestId("tour-fit");
      const ring = page.getByTestId("tour-highlight");
      await expect(async () => {
        if (await fit.isVisible()) await fit.click({ timeout: 2_000 });
        await expect(ring).toBeVisible({ timeout: 1_000 });
      }, `step "${step.id}" should be pointing at ${JSON.stringify(step.anchor)}`).toPass({
        intervals: [250, 500, 1_000],
        timeout: 15_000,
      });

      if (onStep) {
        during = "taking its picture";
        await onStep(step, index);
      }

      // "✓ Done." shows for a beat (1.2 s), then the next step takes over. An
      // action that waits on something slow to draw (150 trials of results on
      // CI) can come back after that beat, so the next step showing is proof
      // of completion too, and so, after the last step, is the bar going
      // away. Judged on the step number, not the words, so the next step
      // naming a shortcut (#463) or holding its words for the pointer can't
      // throw it.
      const untilDone = (timeout: number) =>
        waitForBar(
          page,
          (bar) =>
            bar === null ||
            bar.step === "complete" ||
            bar.step > index + 1 ||
            (bar.step === index + 1 && (bar.text === DONE || bar.done)),
          `step "${step.id}" (${index + 1} of ${steps.length}) should complete after its action`,
          timeout,
        );

      during = "acting on it";
      since = Date.now();
      await act(page, step, untilDone);

      during = "waiting for it to complete";
      since = Date.now();
      await untilDone(COMPLETE_TIMEOUT);

      // A finished step waits for Next (#569); a learner presses it.
      const held = await readBar(page);
      if (held && held.step === index + 1 && held.done) {
        during = "pressing Next after it was done";
        await page.getByTestId("tour-continue").click();
      }
    } catch (error) {
      throw await explain(page, walkthrough, index, during, error, since);
    }
  }
}


/**
 * Click a point of empty canvas (#252): where a component picked up in the
 * palette is put down. Searches the visible pane for a point that is canvas,
 * not a node or an arrow.
 */
export async function clickEmptyCanvas(page: import("@playwright/test").Page) {
  const spot = await page.evaluate(() => {
    const pane = document.querySelector(".react-flow__pane")!.getBoundingClientRect();
    for (const fy of [0.85, 0.7, 0.55, 0.4, 0.25])
      for (const fx of [0.15, 0.3, 0.5, 0.7, 0.85]) {
        const x = pane.left + pane.width * fx, y = pane.top + pane.height * fy;
        if (document.elementFromPoint(x, y)?.classList.contains("react-flow__pane")) return { x, y };
      }
    return null;
  });
  if (!spot) throw new Error("no empty canvas to put the component on");
  await page.mouse.click(spot.x, spot.y);
}
