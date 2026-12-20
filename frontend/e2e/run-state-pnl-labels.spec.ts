/**
 * Run State shows PsyNeuLink labels as the trial cards do (#540).
 *
 * Opens models/custom/stroop_with_labels.py and runs two trials typed as
 * labels. Stepping through the trace, Run State shows each input node's
 * typed label beside its numbers (`red`, `color naming`), and the response
 * node's output label beside its value (`red` when naming the colour, `green`
 * when reading the word), matching the Run tab's trial cards.
 */
import { mutatingTest as test, expect, openExecution } from "./test-base";
import type { Page } from "@playwright/test";
import { copyFileSync, mkdtempSync, realpathSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const SHOTS = process.env.PNV_SCREENSHOT_DIR;
const MODEL = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../models/custom/stroop_with_labels.py",
);

/** Step the trace forward until `testId` shows in Run State. */
async function stepUntil(page: Page, testId: string) {
  const target = page.getByTestId("execution-run-state").getByTestId(testId);
  for (let i = 0; i < 40 && !(await target.isVisible()); i++) {
    await page.getByTestId("trace-next-step").click();
  }
  await expect(target).toBeVisible();
  return target;
}

test("Run State shows the typed input labels and the response's output label", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "labels540-"));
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

  // Two trials, both with a red colour and a green word: name the colour,
  // then read the word.
  await openExecution(page);
  const panel = page.getByTestId("run-panel");
  for (const [i, task] of ["color naming", "word reading"].entries()) {
    await panel.getByTestId(`run-trial-input-color_input-${i + 1}`).fill("red");
    await panel.getByTestId(`run-trial-input-word_input-${i + 1}`).fill("green");
    await panel.getByTestId(`run-trial-input-task_input-${i + 1}`).fill(task);
  }
  while ((await panel.getByRole("button", { name: /^Remove trial / }).count()) > 2) {
    await panel.getByRole("button", { name: /^Remove trial / }).last().click();
  }
  await panel.getByTestId("execution-run").click();
  await expect(panel.getByTestId("run-trial-2-label-response")).toHaveText("green", { timeout: 60_000 });

  // Trial 1, at its first step: the inputs, with the labels they were given.
  // A run shows its finished results; Step through starts at step 1 (#611).
  await panel.getByTestId("run-step-through").click();
  await openExecution(page, "run-state");
  const state = page.getByTestId("execution-run-state");
  await expect(state.getByTestId("runstate-input-label-color_input")).toHaveText("red");
  await expect(state.getByTestId("runstate-input-label-word_input")).toHaveText("green");
  await expect(state.getByTestId("runstate-input-label-task_input")).toHaveText("color naming");
  if (SHOTS) await state.locator("table").screenshot({ path: path.join(SHOTS, "run-state-input-labels.png") });

  // The response step: naming the colour of a red ink says red.
  const response = await stepUntil(page, "runstate-label-response");
  await expect(response).toHaveText("red");
  await expect(response).toHaveAttribute("data-tip", /PsyNeuLink output label/);
  if (SHOTS) await state.locator("table").screenshot({ path: path.join(SHOTS, "run-state-response-label.png") });

  // On into trial 2: reading the word says green, and the task reads as typed.
  await stepUntil(page, "runstate-input-label-task_input");
  while ((await state.getByTestId("runstate-input-label-task_input").textContent()) !== "word reading") {
    await page.getByTestId("trace-next-step").click();
  }
  await expect(state.getByText(/Trial 2 of 2/)).toBeVisible();
  await expect(await stepUntil(page, "runstate-label-response")).toHaveText("green");
});
