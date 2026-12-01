/**
 * A model's own inputs written with labels open in the Run tab, as labels (#539).
 *
 * models/custom/stroop_with_labels.py declares
 * `congruent_and_incongruent = {color_input: ['red', …], task_input:
 * ['color naming', …], …}`. The Run tab used to skip it (it read every value
 * as a number) and open with numeric defaults. Now it is offered in the From
 * menu and opened with, each label shown as its text with its value beside it,
 * and running it sends the labels and reads the response by label.
 */
import { mutatingTest as test, expect } from "./test-base";
import { copyFileSync, mkdtempSync, realpathSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const SHOTS = process.env.PNV_SCREENSHOT_DIR;
const MODEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../models/custom/stroop_with_labels.py");

test("a declared input set written with labels opens in the Run tab as labels", { tag: "@ci" }, async ({ page }) => {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "sets539-"));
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

  await page.getByTestId("tab-run").click();
  const panel = page.getByTestId("run-panel");
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "sets-run-tab-on-open.png") });
  await expect(page.getByTestId("run-input-set")).toHaveValue("congruent_and_incongruent", { timeout: 10_000 });
  await expect(panel.getByTestId("run-trial-input-color_input-1")).toHaveValue("red");
  await expect(panel.getByTestId("run-trial-input-word_input-2")).toHaveValue("green");
  await expect(panel.getByTestId("run-trial-input-task_input-3")).toHaveValue("word reading");
  await expect(panel.getByTestId("run-trial-label-value-task_input-1")).toHaveText("= [1, 0]");
  await expect(panel.getByRole("button", { name: /^Remove trial / })).toHaveCount(4);

  const [request, response] = await Promise.all([
    page.waitForRequest((r) => r.url().endsWith("/api/model/run") && r.method() === "POST"),
    page.waitForResponse((r) => r.url().endsWith("/api/model/run") && r.request().method() === "POST", { timeout: 60_000 }),
    panel.getByRole("button", { name: /Run Model/ }).click(),
  ]);
  expect(response.ok()).toBe(true);
  const sent = (request.postDataJSON() as { inputs: Record<string, unknown[]> }).inputs;
  expect(sent.task_input).toEqual(["color naming", "color naming", "word reading", "word reading"]);
  for (const [i, answer] of ["red", "red", "green", "green"].entries()) {
    await expect(panel.getByTestId(`run-trial-${i + 1}-label-response`)).toHaveText(answer);
  }
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "sets-after-run.png") });
});
