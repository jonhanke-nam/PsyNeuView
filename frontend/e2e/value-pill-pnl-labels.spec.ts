/**
 * The value pills on the graph show PsyNeuLink labels, as Run State does (#588).
 *
 * Opens the labels example (Open ▸ Demos ▸ Examples ▸ Stroop With Labels)
 * and runs it with the inputs it comes with: four trials written as labels,
 * the first naming the colour of the word RED in red ink. At the first step
 * the task input's pill shows the label it was given (`color naming`); at
 * the response step the response's pill shows the output label its value
 * matches (`red`), beside the numbers, with the label's meaning on hover.
 *
 * Also checks the status line's warning badge on this example (#588): the
 * example loads with no warnings, so there is no badge.
 */
import { mutatingTest as test, expect, openExecution } from "./test-base";
import type { Page } from "@playwright/test";
import path from "path";

const SHOTS = process.env.PNV_SCREENSHOT_DIR;

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.screenshot({ path: path.join(SHOTS, name) });
}

/** A close-up of one node and its pill (and the hover below it). */
async function nodeShot(page: Page, id: string, name: string, below = 40) {
  if (!SHOTS) return;
  const b = (await page.locator(`.react-flow__node[data-id="${id}"]`).boundingBox())!;
  await page.screenshot({
    path: path.join(SHOTS, name),
    clip: { x: b.x - 60, y: b.y - 20, width: b.width + 120, height: b.height + below },
  });
}

// Sharper close-ups for the review sheet.
test.use({ deviceScaleFactor: 2 });

test("value pills show the typed input label and the response's output label", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  // The catalogs are in File ▸ Open (#712).
  await page.getByTestId("file-menu-open").click();
  await page.getByTestId("open-menu-example-stroop_with_labels").click();
  await expect(page.locator('.react-flow__node[data-id="task_input"]')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("diagnostics-toggle")).toBeVisible();
  await shot(page, "01-opened-status-line.png");
  await expect(page.getByTestId("diagnostics-warning-count")).toHaveCount(0);

  // Run the four trials the example comes with.
  await openExecution(page);
  const panel = page.getByTestId("run-panel");
  await panel.getByTestId("execution-run").click();
  await expect(panel.getByTestId("run-trial-1-label-response")).toHaveText("red", { timeout: 60_000 });

  // Step 1 runs the inputs: the task input's pill shows its typed label.
  // A run shows its finished results; Step through starts at step 1 (#611).
  await panel.getByTestId("run-step-through").click();
  const taskPill = page.getByTestId("value-pill-task_input");
  await expect(taskPill).toBeVisible({ timeout: 15_000 });
  await shot(page, "02-inputs-step.png");
  await nodeShot(page, "task_input", "02a-task-input-pill.png");
  await nodeShot(page, "color_input", "02b-color-input-pill.png");
  await expect(page.getByTestId("value-pill-label-task_input")).toHaveText("color naming");
  await expect(page.getByTestId("value-pill-label-color_input")).toHaveText("red");

  // On to the response: naming the colour of red ink says red.
  const responsePill = page.getByTestId("value-pill-response");
  for (let i = 0; i < 10 && !(await responsePill.isVisible()); i++) {
    await page.getByTestId("trace-next-step").click();
  }
  await expect(responsePill).toBeVisible();
  await shot(page, "03-response-step.png");
  await nodeShot(page, "response", "03a-response-pill.png");
  const label = page.getByTestId("value-pill-label-response");
  await expect(label).toHaveText("red");
  await expect(label).toHaveAttribute("data-label-kind", "output");
  // The numbers are still there beside it, in plain words (#609): no brackets.
  await expect(responsePill).toContainText(/red\s*1 · 0/);

  // The hover says what the label is.
  await responsePill.hover();
  await page.waitForTimeout(200);
  await nodeShot(page, "response", "04a-response-hover-closeup.png", 160);
  await expect(page.getByTestId("value-pill-label-title-response")).toContainText("PsyNeuLink output label");
  await shot(page, "04-response-hover.png");
});
