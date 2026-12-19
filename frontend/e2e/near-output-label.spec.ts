/**
 * A value near an output label shows "≈ red" only when the node's switch is on (#541).
 *
 * Opens the labels example (models/custom/stroop_with_labels.py) with output
 * labels red = [1, 0] and green = [0, 1] added to its graded `output` layer,
 * as in the review for #537. Its values, e.g. [0.82, 0.18], never equal a
 * label, so PsyNeuLink reports none. With the switch off (the default) the
 * trial cards show the numbers only; with it on, in the Inspector under
 * Output labels, they show "≈ red", with the distance in the tooltip. The
 * one-hot `response` keeps PsyNeuLink's own exact label, unchanged.
 */
import { mutatingTest as test, expect, openExecution } from "./test-base";
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const SHOTS = process.env.PNV_SCREENSHOT_DIR;
const MODEL = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../models/custom/stroop_with_labels.py",
);

test("the nearest output label shows as ≈ only with the node's switch on", { tag: "@ci" }, async ({ page }) => {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "near541-"));
  const model = path.join(dir, "stroop_with_labels.py");
  const source = readFileSync(MODEL, "utf8");
  const graded = "    function=pnl.Logistic(),\n    name='output',\n";
  expect(source).toContain(graded);
  writeFileSync(
    model,
    source.replace(
      graded,
      "    function=pnl.Logistic(),\n    params={pnl.OUTPUT_LABELS_DICT: {'red': [1, 0], 'green': [0, 1]}},\n    name='output',\n",
    ),
  );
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
  const trials = [
    ["red", "red", "color naming"],
    ["green", "green", "word reading"],
  ];
  for (const [i, [colour, word, task]] of trials.entries()) {
    await panel.getByTestId(`run-trial-input-color_input-${i + 1}`).fill(colour);
    await panel.getByTestId(`run-trial-input-word_input-${i + 1}`).fill(word);
    await panel.getByTestId(`run-trial-input-task_input-${i + 1}`).fill(task);
  }
  while ((await panel.getByRole("button", { name: /^Remove trial / }).count()) > 2) {
    await panel.getByRole("button", { name: /^Remove trial / }).last().click();
  }
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/api/model/run") && r.request().method() === "POST", { timeout: 60_000 }),
    panel.getByTestId("execution-run").click(),
  ]);
  expect(response.ok()).toBe(true);

  // Switch off (the default): output's graded values show their numbers only.
  await expect(panel.getByTestId("run-trial-1-label-response")).toHaveText("red");
  await expect(panel.getByTestId("run-trial-1-label-output")).toHaveCount(0);
  await expect(panel.getByTestId("run-trial-1-label-output-near")).toHaveCount(0);
  await expect(panel.getByTestId("run-trial-2-label-output-near")).toHaveCount(0);

  // Turn on output's switch, in the Inspector under its output labels.
  await page.locator('.react-flow__node[data-id="output"]').click();
  await page.getByTestId("tab-inspector").click();
  const toggle = page.getByTestId("labels-output-near-switch");
  await expect(toggle).not.toBeChecked();
  await expect(page.getByTestId("labels-output-near-switch-label")).toHaveAttribute("data-tip", /not PsyNeuLink's/);
  await toggle.check();

  // Switch on: the nearest label, marked as near, with how far in its tooltip.
  await page.getByTestId("tab-execution").click();
  const near1 = panel.getByTestId("run-trial-1-label-output-near");
  await expect(near1).toHaveText("≈ red");
  await expect(near1).toHaveAttribute("data-label-match", "near");
  // [0.822, 0.178] is sqrt(2) × 0.178 ≈ 0.251 from red's [1, 0].
  await expect(near1).toHaveAttribute("data-tip", /Closest label: red, distance 0\.25\d/);
  await expect(near1).toHaveAttribute("data-tip", /Euclidean/);
  await expect(panel.getByTestId("run-trial-2-label-output-near")).toHaveText("≈ green");
  // PsyNeuLink's own exact label stays as it was, and is never also "near".
  await expect(panel.getByTestId("run-trial-1-label-output")).toHaveCount(0);
  await expect(panel.getByTestId("run-trial-1-label-response")).toHaveText("red");
  await expect(panel.getByTestId("run-trial-1-label-response-near")).toHaveCount(0);
  if (SHOTS) await panel.getByTestId("run-trial-card-1").screenshot({ path: path.join(SHOTS, "near-label-541-on.png") });
});
