/**
 * The run plots' new views (#615, rc5), on Stroop With Labels:
 *
 *  - Answers by trial: the response's PsyNeuLink label on each trial, and a
 *    ✓ or ✗ once an input is picked as the expected answer (C);
 *  - Plot nodes: pick a node, see its own chart, switch it to a heatmap (A, B);
 *  - Export ▸ YAML: the data in PsyNeuLink's shape (Trial counted from 0).
 *
 * The logic (accuracy, targets, the picker's items, the heatmap's scale) is
 * unit-tested in src/utils/runPlots.test.ts.
 */
import { mutatingTest as test, expect, openExecution } from "./test-base";
import { copyFileSync, mkdtempSync, readFileSync, realpathSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const SHOTS = process.env.PNV_SCREENSHOT_DIR;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const LABELS = path.resolve(HERE, "../../models/custom");

test("Stroop With Labels: answers by trial, a picked node as lines and heatmap, and YAML", { tag: "@ci" }, async ({ page }) => {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "plots615-rc5-"));
  const model = path.join(dir, "stroop_with_labels.py");
  copyFileSync(path.join(LABELS, "stroop_with_labels.py"), model);
  copyFileSync(path.join(LABELS, "stroop_with_labels.elements.yaml"), path.join(dir, "stroop_with_labels.elements.yaml"));

  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("status-bar")).toHaveCount(0, { timeout: 30_000 });
  await openExecution(page);

  const panel = page.getByTestId("run-panel");
  await panel.getByTestId("run-trial-input-color_input-1").fill("red");
  await panel.getByTestId("run-trial-input-word_input-1").fill("red");
  await panel.getByTestId("run-trial-input-task_input-1").fill("color naming");
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/api/model/run") && r.request().method() === "POST", { timeout: 60_000 }),
    panel.getByTestId("execution-run").click(),
  ]);
  expect(response.ok()).toBe(true);
  await panel.getByText("Trial-by-trial line charts", { exact: true }).click();

  // C: the congruent trial's answer is red, and red is what the colour said.
  const answers = panel.getByTestId("answers-chart-0");
  // Trial 1 (the model's own set may add more): congruent red, colour naming.
  await expect(answers).toHaveAttribute("data-answers", /^red(\||$)/);
  await answers.getByTestId("answers-chart-0-expected").selectOption("color_input");
  await expect(answers).toHaveAttribute("data-answers", /^red✓(\||$)/);
  await expect(answers.getByTestId("answers-chart-0-tally")).toHaveText(/^\d+ of \d+ as expected$/);

  // A: pick the graded evidence; B: draw it as a heatmap.
  const plots = panel.getByTestId("node-plots");
  await plots.getByTestId("node-plots-pick-output").click();
  const chart = plots.getByTestId("node-plot-output");
  await expect(chart).toHaveAttribute("data-view", "lines");
  await expect(chart).toHaveAttribute("data-series", "evidence_red|evidence_green");
  await chart.getByTestId("node-plot-output-heatmap").click();
  await expect(chart).toHaveAttribute("data-view", "heatmap");
  if (SHOTS) await panel.getByTestId("results-charts").screenshot({ path: path.join(SHOTS, "run-plots-rc5-01-labels.png") });

  // Export ▸ YAML: PsyNeuLink's shape, with the model named.
  await chart.getByTestId("node-plot-output-export").click();
  const [yaml] = await Promise.all([page.waitForEvent("download"), page.getByTestId("chart-export-yaml").click()]);
  expect(yaml.suggestedFilename()).toBe("stroop_with_labels.output.yaml");
  const text = readFileSync(await yaml.path(), "utf8");
  expect(text).toContain("model: stroop_with_labels.py");
  expect(text).toContain("counted_from: 0");
  expect(text).toMatch(/Trial: \[0[,\]]/);
});
