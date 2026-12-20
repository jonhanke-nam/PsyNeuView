/**
 * The run charts made correct and usable (#615).
 *
 *  - Stroop: the Composition Output has a chart for each of the decision's
 *    two output ports, DECISION_VARIABLE and RESPONSE_TIME (it showed only the
 *    first), in different colours (they were all black); Node Values by Trial
 *    keeps the response time too.
 *  - Export ▸ CSV downloads the plotted data in long format; Export ▸ PNG
 *    downloads an image.
 *  - Stroop With Labels: the charts name elements by the element-names file
 *    (evidence_red), not output[0].
 */
import { mutatingTest as test, expect, openExecution } from "./test-base";
import { copyFileSync, mkdtempSync, readFileSync, realpathSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";
import type { Page } from "@playwright/test";

const SHOTS = process.env.PNV_SCREENSHOT_DIR;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const STROOP = path.resolve(HERE, "../../backend/reference_models/stroop_reference_basic.py");
const LABELS = path.resolve(HERE, "../../models/custom");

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

async function run(page: Page) {
  const panel = page.getByTestId("run-panel");
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/api/model/run") && r.request().method() === "POST", { timeout: 60_000 }),
    panel.getByTestId("execution-run").click(),
  ]);
  expect(response.ok()).toBe(true);
  // The line charts sit folded under the trial cards.
  await panel.getByText("Trial-by-trial line charts", { exact: true }).click();
  await expect(panel.getByTestId("results-charts")).toBeVisible();
  return panel;
}

test("Stroop's Composition Output charts both of the decision's ports, in different colours, and exports", { tag: "@ci" }, async ({ page }) => {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "plots615-"));
  const model = path.join(dir, "stroop_reference_basic.py");
  copyFileSync(STROOP, model);
  await open(page, model);
  await openExecution(page);
  const panel = await run(page);

  const first = panel.getByTestId("composition-output-chart-0");
  const second = panel.getByTestId("composition-output-chart-1");
  await expect(first).toContainText("DECISION_VARIABLE");
  await expect(second).toContainText("RESPONSE_TIME");
  const colours = [await first.getAttribute("data-colors"), await second.getAttribute("data-colors")];
  expect(colours[0]).toBeTruthy();
  expect(colours[1]).toBeTruthy();
  expect(colours[0]).not.toBe(colours[1]);

  // Node Values by Trial keeps the decision's second port.
  await expect(panel.getByTestId("node-values-chart")).toHaveAttribute("data-series", /decision: RESPONSE_TIME/);
  if (SHOTS) await panel.getByTestId("results-charts").screenshot({ path: path.join(SHOTS, "run-plots-01-stroop.png") });

  // Export ▸ CSV: the plotted points in long format.
  await second.getByTestId("composition-output-chart-1-export").click();
  const [csv] = await Promise.all([page.waitForEvent("download"), page.getByTestId("chart-export-csv").click()]);
  expect(csv.suggestedFilename()).toBe("stroop_reference_basic.composition-output-decision-response_time.csv");
  const lines = readFileSync(await csv.path(), "utf8").trim().split("\n");
  expect(lines[0]).toBe("trial,node,port,element,value");
  expect(lines[1]).toMatch(/^1,decision,RESPONSE_TIME,0,-?[0-9.e+-]+$/);

  // Export ▸ PNG: an image.
  await panel.getByTestId("node-values-chart-export").click();
  const [png] = await Promise.all([page.waitForEvent("download"), page.getByTestId("chart-export-png").click()]);
  expect(png.suggestedFilename()).toBe("stroop_reference_basic.node-values-by-trial.png");
  const bytes = readFileSync(await png.path());
  expect(bytes.subarray(1, 4).toString("ascii")).toBe("PNG");
});

test("Stroop With Labels' charts name elements by the element-names file", { tag: "@ci" }, async ({ page }) => {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "plots615-labels-"));
  const model = path.join(dir, "stroop_with_labels.py");
  copyFileSync(path.join(LABELS, "stroop_with_labels.py"), model);
  copyFileSync(path.join(LABELS, "stroop_with_labels.elements.yaml"), path.join(dir, "stroop_with_labels.elements.yaml"));
  await open(page, model);
  await openExecution(page);
  const inputs = page.getByTestId("run-panel");
  await inputs.getByTestId("run-trial-input-color_input-1").fill("red");
  await inputs.getByTestId("run-trial-input-word_input-1").fill("green");
  await inputs.getByTestId("run-trial-input-task_input-1").fill("color naming");
  const panel = await run(page);

  const values = panel.getByTestId("node-values-chart");
  await expect(values).toHaveAttribute("data-series", /(^|\|)evidence_red(\||$)/);
  await expect(values).toHaveAttribute("data-series", /(^|\|)say_green(\||$)/);
  await expect(values).not.toHaveAttribute("data-series", /output\[0\]/);
  await expect(panel.getByTestId("composition-output-chart-0")).toHaveAttribute("data-series", "say_red|say_green");
  if (SHOTS) await panel.getByTestId("results-charts").screenshot({ path: path.join(SHOTS, "run-plots-02-labels.png") });
});
