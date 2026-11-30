/**
 * Editing a node's PsyNeuLink labels in the Inspector (#459, step 4).
 *
 * Opens a small model (backend/tests/fixtures/value_labels.py) whose
 * color_input has the shorthand input labels red, green and blue. Adds a
 * label "cyan" = [0, 1, 1]: a value of the wrong shape is refused before
 * anything is sent; the added label is written into the model code in the
 * same shorthand, is one Undo step, survives opening the model again, and
 * Run then takes it as an input, with the results of the same run in numbers. Renaming and removing a label write back
 * too.
 */
import { mutatingTest as test, expect } from "./test-base";
import type { Page } from "@playwright/test";
import { copyFileSync, mkdtempSync, readFileSync, realpathSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const SHOTS = process.env.PNV_SCREENSHOT_DIR;
const FIXTURE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../backend/tests/fixtures/value_labels.py",
);

async function open(page: Page, model: string) {
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("status-bar")).toHaveCount(0, { timeout: 30_000 });
}

async function saveLabel(page: Page, kind: "input" | "output") {
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/api/model/update-labels"), { timeout: 60_000 }),
    page.getByTestId(`labels-${kind}-edit-save`).click(),
  ]);
  expect(response.ok()).toBe(true);
}

test("add a PsyNeuLink label in the Inspector, then use it in Run", { tag: "@ci" }, async ({ page }) => {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "labels459-edit-"));
  const model = path.join(dir, "value_labels.py");
  copyFileSync(FIXTURE, model);
  await open(page, model);

  await page.locator('.react-flow__node[data-id="color_input"]').click();
  const section = page.getByTestId("labels-input-section");
  await expect(section.getByTestId("labels-input-row")).toHaveText(["red = [1, 0, 0]", "green = [0, 1, 0]", "blue = [0, 0, 1]"]);

  // A value that doesn't fit the port is refused before anything is sent.
  await section.getByTestId("labels-input-add-0").click();
  await section.getByTestId("labels-input-edit-name").fill("cyan");
  await section.getByTestId("labels-input-edit-value").fill("[0, 1]");
  await section.getByTestId("labels-input-edit-save").click();
  await expect(section.getByTestId("labels-input-edit-error")).toHaveText("This port takes 3 numbers; this has 2.");
  await section.getByTestId("labels-input-edit-name").fill("red");
  await section.getByTestId("labels-input-edit-value").fill("[0, 1, 1]");
  await expect(section.getByTestId("labels-input-edit-error")).toContainText('already has a label called "red"');
  if (SHOTS) await section.screenshot({ path: path.join(SHOTS, "edit-01-refused.png") });

  // Added: written into the code in the same shorthand, as one Undo step.
  await section.getByTestId("labels-input-edit-name").fill("cyan");
  await saveLabel(page, "input");
  await expect(section.getByTestId("labels-input-row")).toHaveText([
    "red = [1, 0, 0]", "green = [0, 1, 0]", "blue = [0, 0, 1]", "cyan = [0, 1, 1]",
  ]);
  expect(readFileSync(model, "utf8")).toContain(
    "pnl.INPUT_LABELS_DICT: {\n            'red': [1, 0, 0],\n            'green': [0, 1, 0],\n" +
      "            'blue': [0, 0, 1],\n            'cyan': [0, 1, 1],\n        },",
  );
  if (SHOTS) await section.screenshot({ path: path.join(SHOTS, "edit-02-added.png") });

  // One Undo takes the label back out of the model. As for every Inspector
  // edit, Undo doesn't write the file (#1349): the model is marked unsaved,
  // the file keeps the label until a save, and Run runs what is shown, so
  // "cyan" is no longer a label there.
  await page.getByTestId("undo-button").click();
  await expect(section.getByTestId("labels-input-row")).toHaveCount(3);
  await expect(page.getByTestId("unsaved-dot")).toBeVisible();
  expect(readFileSync(model, "utf8")).toContain("'cyan': [0, 1, 1],");
  await page.getByTestId("tab-run").click();
  const runPanel = page.getByTestId("run-panel");
  await runPanel.getByTestId("run-trial-input-color_input-1").fill("cyan");
  await expect(runPanel.getByTestId("run-trial-input-error-color_input-1")).toContainText("isn't a label of this port");
  await runPanel.getByTestId("run-trial-input-color_input-1").fill("[0, 0, 0]");
  await page.getByTestId("tab-inspector").click();
  // Redo puts it back, and the model matches the file again.
  await page.getByTestId("redo-button").click();
  await expect(section.getByTestId("labels-input-row")).toHaveCount(4);
  await expect(page.getByTestId("unsaved-dot")).toHaveCount(0);

  // Opened again, the label is still there.
  await open(page, model);
  await page.locator('.react-flow__node[data-id="color_input"]').click();
  await expect(page.getByTestId("labels-input-section").getByTestId("labels-input-row").last()).toHaveText("cyan = [0, 1, 1]");

  // Run takes the new label as an input.
  await page.getByTestId("tab-run").click();
  const panel = page.getByTestId("run-panel");
  await panel.getByTestId("run-trial-input-color_input-1").fill("cyan");
  await expect(panel.getByTestId("run-trial-label-value-color_input-1")).toHaveText("= [0, 1, 1]");
  const run = async () => {
    const [request, response] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith("/api/model/run") && r.method() === "POST"),
      page.waitForResponse((r) => r.url().endsWith("/api/model/run") && r.request().method() === "POST", { timeout: 60_000 }),
      panel.getByRole("button", { name: /Run Model/ }).click(),
    ]);
    expect(response.ok()).toBe(true);
    const sent = (request.postDataJSON() as { inputs: Record<string, unknown[]> }).inputs;
    return { sent, results: ((await response.json()) as { results: unknown }).results };
  };
  const labelled = await run();
  expect(labelled.sent.color_input[0]).toBe("cyan");
  // The same run with cyan's numbers gives the same results.
  await panel.getByTestId("run-trial-input-color_input-1").fill("[0, 1, 1]");
  const numeric = await run();
  expect(numeric.sent.color_input[0]).toEqual([0, 1, 1]);
  expect(labelled.results).toEqual(numeric.results);
});

test("rename and remove a PsyNeuLink label, written back each time", { tag: "@ci" }, async ({ page }) => {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "labels459-edit-"));
  const model = path.join(dir, "value_labels.py");
  copyFileSync(FIXTURE, model);
  await open(page, model);
  await page.locator('.react-flow__node[data-id="color_input"]').click();

  // Output labels: rename green to leaf, with a new value.
  const out = page.getByTestId("labels-output-section");
  await out.getByTestId("labels-output-edit-green").click();
  await out.getByTestId("labels-output-edit-name").fill("leaf");
  await out.getByTestId("labels-output-edit-value").fill("0, 1, 0.5");
  await saveLabel(page, "output");
  await expect(out.getByTestId("labels-output-row")).toHaveText(["red = [1, 0, 0]", "leaf = [0, 1, 0.5]"]);
  expect(readFileSync(model, "utf8")).toContain("'leaf': [0, 1, 0.5],");

  // Remove both: the entry goes from params, and the input labels stay.
  for (const label of ["red", "leaf"]) {
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith("/api/model/update-labels")),
      out.getByTestId(`labels-output-remove-${label}`).click(),
    ]);
    expect(response.ok()).toBe(true);
  }
  await expect(page.getByTestId("labels-output-section")).toHaveCount(0);
  await expect(page.getByTestId("labels-output-start")).toBeVisible();
  const source = readFileSync(model, "utf8");
  // color_input's own definition only: colour_name keeps its output labels
  // (the fixture gained them for the results-by-label test, #505).
  const colorInput = source.slice(source.indexOf("color_input = "), source.indexOf("\n)\n", source.indexOf("color_input = ")));
  expect(colorInput).not.toContain("OUTPUT_LABELS_DICT");
  expect(colorInput).toContain("pnl.INPUT_LABELS_DICT: {\n            'red': [1, 0, 0],");
});

test("Undo of a parameter edit treats the file the same way (#1349)", { tag: "@ci" }, async ({ page }) => {
  // The comparison for the label edits above: an ordinary parameter edit
  // writes the file, and Undo restores the model without writing it.
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "labels459-edit-"));
  const model = path.join(dir, "value_labels.py");
  copyFileSync(FIXTURE, model);
  await open(page, model);
  await page.locator('.react-flow__node[data-id="color_input"]').click();
  const slope = page.getByTestId("param-slope").first();
  await slope.fill("2");
  await slope.press("Enter");
  await expect.poll(() => readFileSync(model, "utf8"), { timeout: 30_000 }).toContain("slope=2");
  await expect(page.getByTestId("unsaved-dot")).toHaveCount(0);
  await page.getByTestId("undo-button").click();
  await expect(page.getByTestId("param-slope").first()).toHaveValue("1");
  await expect(page.getByTestId("unsaved-dot")).toBeVisible();
  expect(readFileSync(model, "utf8")).toContain("slope=2");
});
