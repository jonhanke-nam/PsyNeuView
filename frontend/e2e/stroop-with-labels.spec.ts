/**
 * The labels example opens, runs by label and reports its response by label (#534).
 *
 * Opens models/custom/stroop_with_labels.py, the example for PsyNeuLink's own
 * labels (#459). Its inputs take 'red' / 'green' and 'color naming' /
 * 'word reading', and its response has the output labels red and green.
 * Four trials typed as labels are sent as the labels themselves, and each
 * trial's response reads as a label: colour naming says the colour, word
 * reading says the word, even when the other one disagrees.
 */
import { mutatingTest as test, expect } from "./test-base";
import { copyFileSync, mkdtempSync, realpathSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const SHOTS = process.env.PNV_SCREENSHOT_DIR;
const MODEL = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../models/custom/stroop_with_labels.py",
);

test("the labels Stroop runs by label and shows its response as a label", { tag: "@ci" }, async ({ page }) => {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "labels534-"));
  const model = path.join(dir, "stroop_with_labels.py");
  copyFileSync(MODEL, model);
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("status-bar")).toHaveCount(0, { timeout: 30_000 });

  // The Inspector lists the task input's labels.
  await page.locator('.react-flow__node[data-id="task_input"]').click();
  await expect(page.getByTestId("labels-input-section").getByTestId("labels-input-row")).toHaveText([
    "color naming = [1, 0]",
    "word reading = [0, 1]",
  ]);

  // Type the four trials as labels: name the colour of a congruent and an
  // incongruent word, then read a congruent and an incongruent word.
  await page.getByTestId("tab-run").click();
  const panel = page.getByTestId("run-panel");
  const trials = [
    ["red", "red", "color naming"],
    ["red", "green", "color naming"],
    ["green", "green", "word reading"],
    ["red", "green", "word reading"],
  ];
  for (const [i, [colour, word, task]] of trials.entries()) {
    await panel.getByTestId(`run-trial-input-color_input-${i + 1}`).fill(colour);
    await panel.getByTestId(`run-trial-input-word_input-${i + 1}`).fill(word);
    await panel.getByTestId(`run-trial-input-task_input-${i + 1}`).fill(task);
  }
  // Each label shows the value it stands for.
  await expect(panel.getByTestId("run-trial-label-value-task_input-1")).toHaveText("= [1, 0]");
  await expect(panel.getByTestId("run-trial-label-value-word_input-2")).toHaveText("= [0, 1]");
  // Keep just those four trials.
  while ((await panel.getByRole("button", { name: /^Remove trial / }).count()) > 4) {
    await panel.getByRole("button", { name: /^Remove trial / }).last().click();
  }

  const [request, response] = await Promise.all([
    page.waitForRequest((r) => r.url().endsWith("/api/model/run") && r.method() === "POST"),
    page.waitForResponse((r) => r.url().endsWith("/api/model/run") && r.request().method() === "POST", { timeout: 60_000 }),
    panel.getByRole("button", { name: /Run Model/ }).click(),
  ]);
  expect(response.ok()).toBe(true);
  const sent = (request.postDataJSON() as { inputs: Record<string, unknown[]> }).inputs;
  expect(sent.task_input).toEqual(["color naming", "color naming", "word reading", "word reading"]);
  expect(sent.word_input).toEqual(["red", "green", "green", "green"]);
  expect(sent.color_input).toEqual(["red", "red", "green", "red"]);

  // Each trial's response, by label: the colour when naming colours (even
  // under an incongruent word), the word when reading.
  for (const [i, answer] of ["red", "red", "green", "green"].entries()) {
    await expect(panel.getByTestId(`run-trial-${i + 1}-label-response`)).toHaveText(answer);
  }
  if (SHOTS) await panel.screenshot({ path: path.join(SHOTS, "stroop-labels-run.png") });
});
