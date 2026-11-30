/**
 * PsyNeuLink labels as Run and Learn inputs (#459, step 2).
 *
 * Opens a small model (backend/tests/fixtures/value_labels.py): color_input
 * has the shorthand input labels red, green and blue, and task_demand has
 * labels per port (name_colour on RED_task, on and off on WORD_task).
 *
 * Run: a port field takes a label, suggests the port's labels and shows the
 * value it stands for; an unknown label is flagged and blocks the run; the
 * run sends the label text, and its results equal the same run written in
 * numbers. The label survives saving the run and loading it back, and the
 * per-element grid (with its label picker) and the bracket field.
 *
 * Learn (backend/tests/fixtures/value_labels_learning.py): an input label
 * goes as its text, a target label as its numbers.
 */
import { mutatingTest as test, expect } from "./test-base";
import type { Page } from "@playwright/test";
import { copyFileSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

// Screenshots for review go to PNV_SCREENSHOT_DIR when it is set.
const SHOTS = process.env.PNV_SCREENSHOT_DIR;
const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../backend/tests/fixtures");

async function openModel(page: Page, name: string) {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "labels459-"));
  const model = path.join(dir, `${name}.py`);
  copyFileSync(path.join(FIXTURES, `${name}.py`), model);
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("status-bar")).toHaveCount(0, { timeout: 30_000 });
  return dir;
}

async function run(page: Page) {
  const panel = page.getByTestId("run-panel");
  const [request, response] = await Promise.all([
    page.waitForRequest((r) => r.url().endsWith("/api/model/run") && r.method() === "POST"),
    page.waitForResponse((r) => r.url().endsWith("/api/model/run") && r.request().method() === "POST", { timeout: 60_000 }),
    panel.getByRole("button", { name: /Run Model/ }).click(),
  ]);
  expect(response.ok()).toBe(true);
  const body = request.postDataJSON() as { inputs: Record<string, unknown[]> };
  const data = (await response.json()) as { results: unknown };
  return { sent: body.inputs, results: data.results };
}

test("Run takes PsyNeuLink labels, and they run as their numbers", { tag: "@ci" }, async ({ page }) => {
  await openModel(page, "value_labels");
  await page.getByTestId("tab-run").click();
  const panel = page.getByTestId("run-panel");
  const runButton = panel.getByRole("button", { name: /Run Model/ });
  await expect(runButton).toBeVisible();

  const color1 = panel.getByTestId("run-trial-input-color_input-1");
  const color2 = panel.getByTestId("run-trial-input-color_input-2");
  const red1 = panel.getByTestId("run-trial-input-task_demand-1-RED_task");
  const word1 = panel.getByTestId("run-trial-input-task_demand-1-WORD_task");

  // The field suggests the port's own labels, with their values.
  await expect(color1).toHaveAttribute("list", /run-labels-color_input-0/);
  const options = panel.getByTestId("run-label-list-color_input-0").locator("option");
  await expect(options).toHaveCount(3);
  await expect(options.first()).toHaveAttribute("value", "red");
  await expect(options.first()).toHaveAttribute("label", "[1, 0, 0]");

  // A label shows the value it stands for.
  await color1.fill("red");
  await expect(panel.getByTestId("run-trial-label-value-color_input-1")).toHaveText("= [1, 0, 0]");
  await color2.fill("blue");
  await red1.fill("name_colour");
  await word1.fill("on");
  await expect(panel.getByTestId("run-trial-label-value-task_demand-1-WORD_task")).toHaveText("= [1]");
  await expect(panel.getByTestId("run-trial-whole-task_demand-1")).toHaveText('= ["name_colour", "on"]');
  if (SHOTS) await panel.getByTestId("run-trial-group-1").screenshot({ path: path.join(SHOTS, "01-run-labels.png") });

  // An unknown label, or another port's label, is flagged and blocks Run.
  await color1.fill("purple");
  await expect(panel.getByTestId("run-trial-input-error-color_input-1")).toContainText(
    '"purple" isn\'t a label of this port (red, green, blue)',
  );
  await expect(runButton).toBeDisabled();
  if (SHOTS) await panel.getByTestId("run-trial-group-1").screenshot({ path: path.join(SHOTS, "02-run-unknown-label.png") });
  await word1.fill("name_colour");
  await expect(panel.getByTestId("run-trial-input-error-task_demand-1-WORD_task")).toContainText("isn't a label of this port");
  await color1.fill("red");
  await word1.fill("on");
  await expect(runButton).toBeEnabled();

  // Run sends the label text, one trial per entry of the node's list.
  const labelled = await run(page);
  expect(labelled.sent.color_input.slice(0, 2)).toEqual(["red", "blue"]);
  expect(labelled.sent.task_demand[0]).toEqual(["name_colour", "on"]);

  // The same run in numbers gives the same results.
  await color1.fill("[1, 0, 0]");
  await color2.fill("[0, 0, 1]");
  await red1.fill("[1, 0]");
  await word1.fill("[1]");
  const numeric = await run(page);
  expect(numeric.sent.color_input[0]).toEqual([1, 0, 0]);
  expect(labelled.results).toEqual(numeric.results);

  // Saved and loaded back: the label is kept.
  await color1.fill("green");
  await run(page);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    panel.getByRole("button", { name: "YAML", exact: true }).first().click(),
  ]);
  const saved = readFileSync(await download.path(), "utf8");
  expect(saved).toMatch(/- green/);
  await color1.fill("[0, 0, 0]");
  const file = path.join(mkdtempSync(path.join(realpathSync(tmpdir()), "labels459-run-")), download.suggestedFilename());
  writeFileSync(file, saved);
  await page.locator('input[accept*="application/yaml"]').setInputFiles(file);
  await expect(color1).toHaveValue("green");
  await expect(panel.getByTestId("run-trial-label-value-color_input-1")).toHaveText("= [0, 1, 0]");

  // The per-element grid: a label picker, the boxes filled read-only.
  await page.getByTestId("settings-button").click();
  await page.getByTestId("settings-section-general").click();
  await page.getByTestId("setting-run-input-cell-grid").check();
  await page.keyboard.press("Escape");
  const pick = panel.getByTestId("run-trial-label-select-color_input-1");
  await expect(pick).toHaveValue("green");
  const boxes = panel.getByTestId("run-trial-group-1").locator('input[inputmode="decimal"]');
  await expect(boxes.nth(0)).toHaveValue("0");
  await expect(boxes.nth(1)).toHaveValue("1");
  await expect(boxes.nth(1)).toHaveAttribute("readonly", "");
  if (SHOTS) await panel.getByTestId("run-trial-group-1").screenshot({ path: path.join(SHOTS, "03-grid-label-picker.png") });
  await pick.selectOption("blue");
  await expect(boxes.nth(2)).toHaveValue("1");
  // "numbers" turns the label into editable numbers.
  const pick2 = panel.getByTestId("run-trial-label-select-color_input-2");
  const trial2 = panel.getByTestId("run-trial-group-2").locator('input[inputmode="decimal"]');
  await pick2.selectOption("red");
  await expect(trial2.nth(0)).toHaveAttribute("readonly", "");
  await pick2.selectOption("");
  await expect(pick2).toHaveValue("");
  await expect(trial2.nth(0)).toHaveValue("1");
  await expect(trial2.nth(0)).not.toHaveAttribute("readonly", "");

  // Back to the bracket field: the label chosen in the grid is still there.
  await page.getByTestId("settings-button").click();
  await page.getByTestId("settings-section-general").click();
  await page.getByTestId("setting-run-input-cell-grid").uncheck();
  await page.keyboard.press("Escape");
  await expect(color1).toHaveValue("blue");
  await expect(color2).toHaveValue("[1, 0, 0]");
});

test("Learn sends an input label as text and a target label as numbers", { tag: "@ci" }, async ({ page }) => {
  await openModel(page, "value_labels_learning");
  await page.getByTestId("tab-learn").click();
  await page.getByTestId("learn-trials").fill("2");
  await page.getByTestId("learn-input-colour-0-label-0").selectOption("blue");
  await expect(page.getByTestId("learn-input-colour-0-2")).toHaveValue("1");
  await expect(page.getByTestId("learn-input-colour-0-0")).toHaveAttribute("readonly", "");
  await page.getByTestId("learn-output-answer-0-label-0").selectOption("cool");
  await expect(page.getByTestId("learn-output-answer-0-0")).toHaveValue("0");
  await expect(page.getByTestId("learn-output-answer-0-1")).toHaveValue("1");
  // Trial 2 stays in numbers.
  await page.getByTestId("learn-input-colour-1-0").fill("1");
  await page.getByTestId("learn-input-colour-1-1").fill("0");
  await page.getByTestId("learn-input-colour-1-2").fill("0");
  await page.getByTestId("learn-output-answer-1-0").fill("1");
  await page.getByTestId("learn-output-answer-1-1").fill("0");

  if (SHOTS) await page.getByTestId("learn-input-colour-0-label-0").locator("xpath=ancestor::div[2]").screenshot({ path: path.join(SHOTS, "04-learn-labels.png") });
  let body: { inputs: Record<string, unknown[]>; targets: Record<string, unknown[]> } | null = null;
  await page.route("**/api/jobs", async (route) => {
    body = route.request().postDataJSON();
    await route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ detail: "Held for the test." }) });
  });
  await page.getByRole("button", { name: "Start Learning" }).click();
  await expect.poll(() => body).not.toBeNull();
  expect(body!.inputs.colour).toEqual(["blue", [1, 0, 0]]);
  expect(body!.targets.answer).toEqual([[0, 1], [1, 0]]);
});
