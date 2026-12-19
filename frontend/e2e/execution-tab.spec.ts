/**
 * The Execution tab (#868): Run, Learn, Execution mode and Reset in one row;
 * Inputs folded at first, with For trial set inside; after a run, the
 * controls, the results and a chart of the outputs side by side, all following
 * the trace bar; Per-trial values folds with time-step subheadings; no
 * "phase" and no "consideration" anywhere in the tab; Learn trains a model
 * with learning and is grayed out on one without; ⌘Enter (Ctrl+Enter) does
 * what Run does, but not in an ordinary field, and ⇧⌘Enter
 * (Ctrl+Shift+Enter) does what Learn does.
 */
import type { Page } from "@playwright/test";
import { readOnlyTest as test, expect } from "./test-base";

test.use({ viewport: { width: 1600, height: 1000 } });

async function openDemo(page: Page, label: string) {
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("file-menu-open").click();
  await page.getByText(label, { exact: true }).click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("tab-execution").click();
}

const shot = (page: Page, name: string) =>
  process.env.PNV_REVIEW_SHOTS ? page.screenshot({ path: `test-results/review-868/${name}.png` }) : Promise.resolve();

test.describe("the Execution tab", { tag: "@ci" }, () => {
  test("one row of controls; Inputs folded; after a run, three panels that step together", async ({ page }) => {
    test.setTimeout(180_000);
    await openDemo(page, "Scheduling Basics");
    const panel = page.getByTestId("panel-execution");

    // The four controls, in one row.
    const controls = panel.getByTestId("execution-controls");
    const run = controls.getByTestId("execution-run");
    const learn = controls.getByTestId("execution-learn");
    const mode = controls.getByTestId("run-backend");
    const reset = controls.getByTestId("execution-reset");
    await expect(run).toHaveText("Run");
    const boxes = await Promise.all([run, learn, mode, reset].map((l) => l.boundingBox()));
    const mid = (b: { y: number; height: number } | null) => b!.y + b!.height / 2;
    for (const b of boxes) expect(Math.abs(mid(b) - mid(boxes[0]))).toBeLessThanOrEqual(4);
    for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.x).toBeGreaterThan(boxes[i - 1]!.x);

    // No learning: Learn is grayed out, and says why.
    await expect(learn).toBeDisabled();
    await expect(learn).toHaveAttribute("data-tip", "This model has no learning");
    await expect(panel.getByTestId("fold-execution.learning")).toHaveAttribute("aria-expanded", "false");

    // Inputs starts folded, saying how many trials; unfolds to For trial set and the trials.
    const inputs = panel.getByTestId("fold-execution.inputs");
    await expect(inputs).toHaveAttribute("aria-expanded", "false");
    await expect(panel.getByTestId("fold-execution.inputs-note")).toHaveText(/^\d+ trials?$/);
    await shot(page, "01-before-run");
    await inputs.click();
    await expect(panel.getByText("For trial set")).toBeVisible();
    await expect(panel.getByTestId("run-input-set")).toBeVisible();
    await shot(page, "02-inputs-open");

    // #885: Run's tooltip names its key. ⌘Enter (Ctrl+Enter) in an ordinary
    // field is the field's, so it does not run; from another tab it runs,
    // and shows the Execution tab.
    await expect(run).toHaveAttribute("data-tip", /\((⌘Enter|Ctrl\+Enter)\)$/);
    const cell = panel.getByRole("textbox", { name: /, trial 1$/ }).first();
    await cell.focus();
    await page.keyboard.press("ControlOrMeta+Enter");
    // Nothing to wait for when nothing happens: give a run time to start.
    await page.waitForTimeout(500);
    await expect(run).toHaveText("Run");
    await expect(panel.getByTestId("run-results-column")).toBeHidden();
    await page.getByTestId("tab-inspector").click();
    await expect(panel).toBeHidden();
    await page.locator("body").click({ position: { x: 1, y: 1 } });

    // Run: the results and the chart stand beside the controls.
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(panel).toBeVisible();
    const results = panel.getByTestId("run-results-column");
    const chart = panel.getByTestId("run-output-chart");
    await expect(results).toBeVisible({ timeout: 60_000 });
    await expect(chart).toBeVisible();
    const [left, middle, right] = await Promise.all(
      [controls, results, panel.getByTestId("run-chart-column")].map((l) => l.boundingBox()),
    );
    expect(middle!.x).toBeGreaterThan(left!.x);
    expect(right!.x).toBeGreaterThan(middle!.x);

    // Per-trial values folds, with time-step subheadings inside each trial.
    const perTrial = panel.getByTestId("fold-execution.per-trial");
    await expect(perTrial).toHaveAttribute("aria-expanded", "true");
    const card = panel.getByTestId("run-trial-card-1");
    await expect(card.getByTestId("run-trial-time-step-heading").first()).toHaveText(/^Timestep \d+$/);
    await perTrial.click();
    await expect(card).toBeHidden();
    await perTrial.click();
    await expect(card).toBeVisible();

    // Stepping moves the three panels together. A run shows its finished
    // results; Step through starts stepping (#611).
    await page.getByTestId("run-step-through").click();
    await page.getByRole("button", { name: "Next trial", exact: true }).click();
    await expect(panel.getByTestId("run-trial-card-2")).toHaveAttribute("data-active", "true");
    await expect(chart).toHaveAttribute("data-trial", "2");
    await expect(panel.getByTestId("run-state-body")).toContainText("Trial 2");
    await shot(page, "03-after-run");

    // The chart's switch: Trials by default; Time steps plots every step,
    // still following the trace bar, and keeps the chart's size.
    await expect(chart).toHaveAttribute("data-scale", "trials");
    await expect(chart.getByTestId("run-output-chart-trials")).toHaveAttribute("aria-pressed", "true");
    const plotHeight = (await chart.locator(".js-plotly-plot").boundingBox())!.height;
    await chart.getByTestId("run-output-chart-steps").click();
    await expect(chart).toHaveAttribute("data-scale", "steps");
    await expect(chart).toContainText("Outputs by time step");
    const step = Number(await chart.getAttribute("data-step"));
    expect(step).toBeGreaterThan(1);
    await page.getByRole("button", { name: "Next step", exact: true }).click();
    await expect(chart).toHaveAttribute("data-step", String(step + 1));
    expect(Math.abs((await chart.locator(".js-plotly-plot").boundingBox())!.height - plotHeight)).toBeLessThanOrEqual(1);
    await shot(page, "03b-time-steps");
    await chart.getByTestId("run-output-chart-trials").click();
    await expect(chart).toHaveAttribute("data-scale", "trials");

    // Plain words only: no "phase", no PsyNeuLink scheduler terms.
    const text = (await panel.innerText()).toLowerCase();
    expect(text).not.toContain("phase");
    expect(text).not.toContain("consideration");
  });

  test("Learn trains a model with learning, with the shared execution mode", async ({ page }) => {
    test.setTimeout(180_000);
    await openDemo(page, "Hebbian Learning");
    const panel = page.getByTestId("panel-execution");
    const learn = panel.getByTestId("execution-learn");
    await expect(learn).toBeEnabled({ timeout: 30_000 });
    await expect(panel.getByTestId("fold-execution.learning")).toHaveAttribute("aria-expanded", "true");
    // One execution mode control, in the row; the Learning section has none of its own.
    await expect(panel.getByTestId("run-backend")).toHaveCount(1);
    // Its tooltip names its key; the key starts it from another tab, and
    // shows the Execution tab.
    await expect(learn).toHaveAttribute("data-tip", /\((⇧⌘Enter|Ctrl\+Shift\+Enter)\)$/);
    await page.getByTestId("tab-inspector").click();
    await expect(panel).toBeHidden();
    await page.locator("body").click({ position: { x: 1, y: 1 } });
    await page.keyboard.press("ControlOrMeta+Shift+Enter");
    await expect(panel).toBeVisible();
    await expect(panel.getByText(/Training complete/i)).toBeVisible({ timeout: 120_000 });
    await expect(learn).toHaveText("Learn");
    await shot(page, "04-learned");
  });
});
