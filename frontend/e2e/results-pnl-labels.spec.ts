/**
 * A run's results read by PsyNeuLink output label (#459, step 3).
 *
 * Opens a small model (backend/tests/fixtures/value_labels.py) whose
 * colour_name has the output labels red and warm (both [1, 0, 0]) and green.
 * Runs three trials, red, green and blue, and checks that the Results table,
 * the per-trial cards and the CSV and YAML exports show each value's label:
 * "red / warm" for the shared value, "green", and nothing for blue, which
 * matches no label.
 */
import { mutatingTest as test, expect } from "./test-base";
import { copyFileSync, mkdtempSync, readFileSync, realpathSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const SHOTS = process.env.PNV_SCREENSHOT_DIR;
const FIXTURE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../backend/tests/fixtures/value_labels.py",
);

test("Results show each value's PsyNeuLink output label", { tag: "@ci" }, async ({ page }) => {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "labels459-results-"));
  const model = path.join(dir, "value_labels.py");
  copyFileSync(FIXTURE, model);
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
  // The first three of the default trials: red, green, blue.
  for (const [i, colour] of ["red", "green", "blue"].entries()) {
    await panel.getByTestId(`run-trial-input-color_input-${i + 1}`).fill(colour);
    await panel.getByTestId(`run-trial-input-task_demand-${i + 1}-RED_task`).fill("[1, 0]");
    await panel.getByTestId(`run-trial-input-task_demand-${i + 1}-WORD_task`).fill("[1]");
  }
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/api/model/run") && r.request().method() === "POST", { timeout: 60_000 }),
    panel.getByRole("button", { name: /Run Model/ }).click(),
  ]);
  expect(response.ok()).toBe(true);

  // The per-trial cards: colour_name's value with its label.
  const card1 = panel.getByTestId("run-trial-card-1");
  await expect(card1.getByTestId("run-trial-1-label-colour_name")).toHaveText("red / warm");
  await expect(card1.getByTestId("run-trial-1-label-colour_name")).toHaveAttribute("data-tip", /"warm" stands for the same value/);
  await expect(panel.getByTestId("run-trial-2-label-colour_name")).toHaveText("green");
  await expect(panel.getByTestId("run-trial-3-label-colour_name")).toHaveCount(0);
  // response has no labels, so its row shows just the numbers.
  await expect(card1.getByTestId("run-trial-1-label-response")).toHaveCount(0);
  if (SHOTS) await card1.screenshot({ path: path.join(SHOTS, "results-01-trial-card.png") });

  // The Results table: the label beside each output vector that has one.
  await panel.getByTestId("run-results-table-toggle").click();
  await expect(panel.getByTestId("run-results-label-1-2")).toHaveText("red / warm");
  await expect(panel.getByTestId("run-results-label-2-2")).toHaveText("green");
  await expect(panel.getByTestId("run-results-label-3-2")).toHaveCount(0);
  await expect(panel.getByTestId("run-results-label-1-0")).toHaveCount(0);
  if (SHOTS) {
    await panel.getByTestId("run-results-label-1-2").scrollIntoViewIfNeeded();
    await panel.screenshot({ path: path.join(SHOTS, "results-02-table.png") });
  }

  // CSV export: a label column, empty when nothing matches.
  const [csvDownload] = await Promise.all([
    page.waitForEvent("download"),
    panel.getByRole("button", { name: "CSV", exact: true }).first().click(),
  ]);
  const csv = readFileSync(await csvDownload.path(), "utf8").split("\n");
  expect(csv[0]).toBe("trial,output,label,value_0,value_1,value_2");
  expect(csv).toContain("1,colour_name,red / warm,1,0,0");
  expect(csv).toContain("2,colour_name,green,0,1,0");
  expect(csv).toContain("3,colour_name,,0,0,1");

  // YAML export: each trial's labels sit beside its output.
  const [yamlDownload] = await Promise.all([
    page.waitForEvent("download"),
    panel.getByRole("button", { name: "YAML", exact: true }).first().click(),
  ]);
  const saved = readFileSync(await yamlDownload.path(), "utf8");
  expect(saved).toMatch(/labels:\n(\s+- \[\]\n){2}\s+- - red\n\s+- warm/);
});
