/**
 * Trial sets written into the code, from the Run tab (#673).
 *
 * The Trial set selector is always at the top of the Run tab. Typed trials
 * are saved into the model's code as a set (a module-level dict in the shape
 * Composition.run takes), which is still there, and still offered, after the
 * model is opened again; one Undo takes the save back. Trials imported from a
 * CSV file are previewed, loaded into the tab, and run with the same results
 * as the same trials from the set in the code. Choosing another set after a
 * run marks the results out of date (#337).
 *
 * models/custom/stroop_with_labels.py declares `congruent_and_incongruent`,
 * four trials written with labels.
 */
import { mutatingTest as test, expect } from "./test-base";
import type { Page } from "@playwright/test";
import { copyFileSync, mkdtempSync, readFileSync, realpathSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const SHOTS = process.env.PNV_SCREENSHOT_DIR;
test.use({ viewport: { width: 1600, height: 1000 } });
const MODEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../models/custom/stroop_with_labels.py");
const DECLARED = "congruent_and_incongruent";

async function openModel(page: Page, file: string) {
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("status-bar")).toHaveCount(0, { timeout: 30_000 });
  await page.getByTestId("tab-run").click();
}

async function run(page: Page) {
  const panel = page.getByTestId("run-panel");
  const [request, response] = await Promise.all([
    page.waitForRequest((r) => r.url().endsWith("/api/model/run") && r.method() === "POST"),
    page.waitForResponse((r) => r.url().endsWith("/api/model/run") && r.request().method() === "POST", { timeout: 60_000 }),
    panel.getByRole("button", { name: /Run Model/ }).click(),
  ]);
  expect(response.ok()).toBe(true);
  const body = (await response.json()) as { results: { output: number[][] }[] };
  return { sent: (request.postDataJSON() as { inputs: Record<string, unknown[]> }).inputs, results: body.results };
}

function shot(page: Page, name: string) {
  return SHOTS ? page.screenshot({ path: path.join(SHOTS, name) }) : Promise.resolve();
}

test("typed trials saved as a set are written into the code, and a CSV imports and runs the same", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(180_000);
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "sets673-"));
  const model = path.join(dir, "stroop_with_labels.py");
  copyFileSync(MODEL, model);
  await openModel(page, model);
  const panel = page.getByTestId("run-panel");
  const selector = page.getByTestId("run-input-set");

  // Always shown, with the set the code declares and the typed trials.
  await expect(selector).toHaveValue(DECLARED, { timeout: 10_000 });
  await expect(selector.locator("option")).toHaveText([DECLARED, "Typed trials (not saved)"]);
  await expect(page.getByTestId("run-trial-set-hint")).toContainText("Trial sets are dictionaries in your model's code.");
  await shot(page, "01-run-tab-trial-set-selector.png");

  // Run the declared set: these are the results an import must match.
  const declared = await run(page);

  // Choosing "Typed trials" keeps the trials; changing one makes the results out of date.
  await selector.selectOption("");
  await expect(panel.getByTestId("stale-results-warning")).toHaveCount(0);
  await panel.getByTestId("run-trial-input-color_input-1").fill("green");
  await expect(selector).toHaveValue("");
  await expect(panel.getByTestId("stale-results-warning")).toContainText("Out of date: the inputs changed since this run.");
  await panel.getByTestId("stale-results-warning").scrollIntoViewIfNeeded();
  await shot(page, "02-changed-trial-marks-results-out-of-date.png");

  // Save these trials as a set: a name is checked as it's typed.
  await page.getByTestId("run-trial-set-menu-button").click();
  await shot(page, "03-set-menu.png");
  await page.getByTestId("trial-set-menu-save").click();
  const dialog = page.getByTestId("trial-set-name-dialog");
  const name = dialog.getByTestId("trial-set-name");
  await name.fill("2nd try");
  await expect(dialog.getByTestId("trial-set-name-problem")).toContainText("letters, digits and _");
  await expect(dialog.getByTestId("trial-set-name-ok")).toBeDisabled();
  await name.fill("green_first");
  await shot(page, "04-save-these-trials-dialog.png");
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/model/structural-change") && r.request().method() === "POST");
  await dialog.getByTestId("trial-set-name-ok").click();
  expect((await saved).ok()).toBe(true);
  await expect(dialog).toHaveCount(0);
  await expect(selector).toHaveValue("green_first", { timeout: 10_000 });
  const written = readFileSync(model, "utf8");
  expect(written).toContain("green_first = {\n    color_input: [\"green\", \"red\", \"green\", \"red\"],");
  await shot(page, "05-saved-set-chosen.png");

  // One Undo takes the save back out of the code.
  await page.locator(".react-flow__pane").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("ControlOrMeta+z");
  await expect(selector.locator("option", { hasText: "green_first" })).toHaveCount(0, { timeout: 15_000 });
  const source = () => page.evaluate(() => (window as any).__pnvUndoTest.source() as string);
  await expect.poll(source).not.toContain("green_first = {");
  await expect(page.getByTestId("redo-button")).toBeEnabled();
  await page.getByTestId("redo-button").click();
  await expect.poll(source, { timeout: 15_000 }).toContain("green_first = {");
  await expect(selector.locator("option", { hasText: "green_first" })).toHaveCount(1, { timeout: 15_000 });
  await expect.poll(() => readFileSync(model, "utf8"), { timeout: 15_000 }).toContain("green_first = {");

  // Opened again: the set is in the code, and in the selector.
  await openModel(page, model);
  await expect(selector.locator("option")).toHaveText([DECLARED, "green_first", "Typed trials (not saved)"]);
  await selector.selectOption("green_first");
  await expect(panel.getByTestId("run-trial-input-color_input-1")).toHaveValue("green");

  // The Inspector lists the sets that give an input node values.
  await page.locator('.react-flow__node:has-text("color_input")').first().click();
  await page.getByTestId("tab-inspector").click();
  const card = page.getByTestId("inspector-trial-sets");
  await expect(card).toContainText(`${DECLARED}4 trials`);
  await expect(card).toContainText("green_first4 trials");
  await shot(page, "06-inspector-trial-sets.png");
  await card.getByTestId(`inspector-open-set-${DECLARED}`).click();
  await expect(page.getByTestId("panel-run")).toBeVisible();
  await expect(selector).toHaveValue(DECLARED);

  // Import the declared set's trials from a CSV: labels, a vector, and a
  // vector spread across columns. A bad cell is named by its row and column.
  await page.getByTestId("run-trial-file-input").setInputFiles({
    name: "bad.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("color_input,word_input,task_input\nred,red,color naming\nblue,red,color naming\n"),
  });
  const importer = page.getByTestId("trial-import-dialog");
  await expect(importer.getByTestId("trial-import-errors")).toContainText("Row 2, column color_input: “blue” isn't a number");
  await expect(importer.getByTestId("trial-import-load")).toBeDisabled();
  await shot(page, "07-import-preview-with-a-bad-cell.png");
  await page.keyboard.press("Escape");
  await expect(importer).toHaveCount(0);

  const csv = [
    "color_input,word_input[0],word_input[1],task_input",
    "red,1,0,color naming",
    "red,0,1,color naming",
    '"[0, 1]",0,1,word reading',
    "red,0,1,word reading",
  ].join("\n");
  await page.getByTestId("run-trial-file-input").setInputFiles({ name: "stroop.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(importer.getByTestId("trial-import-summary")).toHaveText("4 trials for color_input, word_input, task_input.");
  await shot(page, "08-import-preview.png");
  await importer.getByTestId("trial-import-load").click();
  await expect(selector).toHaveValue("");
  await expect(panel.getByTestId("run-trial-input-color_input-3")).toHaveValue("[0, 1]");
  const imported = await run(page);
  expect(imported.sent.task_input).toEqual(["color naming", "color naming", "word reading", "word reading"]);
  expect(imported.results).toEqual(declared.results);

  // Choosing another set after a run marks the results out of date.
  await selector.selectOption(DECLARED);
  await expect(panel.getByTestId("stale-results-warning")).toBeVisible();
  await expect(panel.getByTestId("run-results-body")).toHaveAttribute("data-stale", "true");
  await panel.getByTestId("stale-results-warning").scrollIntoViewIfNeeded();
  await shot(page, "09-another-set-marks-results-out-of-date.png");
});

const LOGIC_GATES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../backend/demos/logic_gate_network.py");

test("the Learn tab saves its trials as a set in the shape Composition.learn takes", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(120_000);
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "sets673-learn-"));
  const model = path.join(dir, "logic_gate_network.py");
  copyFileSync(LOGIC_GATES, model);
  await openModel(page, model);
  await page.getByTestId("tab-learn").click();
  const selector = page.getByTestId("learn-training-set");
  await expect(selector).toHaveValue("and_gate", { timeout: 10_000 });
  await expect(selector.locator("option")).toHaveText(["and_gate", "or_gate", "xor_gate", "Typed trials (not saved)"]);
  await expect(page.getByTestId("learn-trial-set-hint")).toBeVisible();
  await shot(page, "10-learn-tab-trial-set-selector.png");

  // Changing the trial count makes them typed trials; saved, they're written
  // with their inputs, targets and epochs.
  await page.getByTestId("learn-trials").fill("2");
  await expect(selector).toHaveValue("");
  await page.getByTestId("learn-trial-set-menu-button").click();
  await page.getByTestId("trial-set-menu-save").click();
  const dialog = page.getByTestId("trial-set-name-dialog");
  await dialog.getByTestId("trial-set-name").fill("first_two");
  await dialog.getByTestId("trial-set-name-ok").click();
  await expect(dialog).toHaveCount(0, { timeout: 15_000 });
  await expect(selector).toHaveValue("first_two", { timeout: 10_000 });
  const written = readFileSync(model, "utf8");
  expect(written).toContain('first_two = {\n    "inputs": {\n        in_layer: [[0, 0, 1], [0, 1, 1]],\n    },\n    "targets": {\n        out_layer: [[0], [0]],\n    },\n    "epochs": 50,\n}');
  expect(written.indexOf("first_two = {")).toBeGreaterThan(written.indexOf("xor_gate = {"));
  await shot(page, "11-learn-set-saved.png");
});
