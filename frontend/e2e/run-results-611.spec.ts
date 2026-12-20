/**
 * Run results (#611). After a run the results show finished, not stepping;
 * "Step through" starts stepping (the trace bar appears, card 1 is current
 * with its timestep chip) and "Back to the finished results" ends it. Each
 * card has "Inputs given" and "Values after this trial, in the order they
 * ran", values as "port value" with no braces, and a color key. Settings ▸
 * Appearance ▸ Run results ▸ Show results as ▸ Grid shows one row per trial
 * with each node's port names, a row opens its card, and the grid takes the
 * place of the Results table.
 */
import type { Page } from "@playwright/test";
import { readOnlyTest as test, expect } from "./test-base";

test.use({ viewport: { width: 1600, height: 1000 } });

async function openStroop(page: Page) {
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("file-menu-open").click();
  await page.getByText("Stroop — Basic", { exact: true }).first().click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("tab-execution").click();
}

async function showResultsAs(page: Page, view: "cards" | "grid") {
  await page.getByTestId("settings-button").click();
  await expect(page.getByTestId("settings-panel")).toBeVisible();
  await page.getByTestId("settings-section-appearance").click();
  await page.getByTestId("setting-run-results-view").selectOption(view);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-panel")).toBeHidden();
}

test.describe("run results (#611)", { tag: "@ci" }, () => {
  test("finished first, Step through, clear cards, and the grid option", async ({ page }) => {
    test.setTimeout(180_000);
    await openStroop(page);
    const panel = page.getByTestId("panel-execution");
    await panel.getByTestId("execution-run").click();
    const card1 = panel.getByTestId("run-trial-card-1");
    await expect(card1).toBeVisible({ timeout: 60_000 });

    // Finished, not stepping: no trace bar, no current card, Step through offered.
    await expect(panel.getByTestId("run-stepping-state")).toHaveText(/^Finished/);
    await expect(page.getByTestId("trace-bar")).toHaveCount(0);
    await expect(panel.locator('[data-testid^="run-trial-card-"][data-active="true"]')).toHaveCount(0);
    await expect(panel.locator('[data-testid="run-trial-node-band"][data-step]')).toHaveCount(0);

    // One wording for the time.
    await expect(panel.getByTestId("run-time")).toHaveText(/^· ran in \d+\.\d s( \(\d+\.\d s in PsyNeuLink\))?$/);

    // The card: two headed sections, a color key, role squares, plain values.
    await expect(card1.getByTestId("run-trial-inputs-heading")).toHaveText("Inputs given");
    await expect(card1.getByTestId("run-trial-values-heading")).toHaveText("Values after this trial, in the order they ran");
    const key = panel.getByTestId("run-results-color-key");
    await expect(key).toContainText("input");
    await expect(key).toContainText("internal");
    await expect(card1.getByTestId("run-role-square").first()).toBeVisible();
    const input = card1.getByTestId("run-trial-1-in-color_input");
    await expect(input).toBeVisible();
    await expect(input).not.toContainText("{");
    await expect(input).not.toContainText("[");
    // The DDM's two output ports read on one row, by port.
    const decision = card1.getByTestId("run-trial-1-out-decision");
    await expect(decision).toContainText("DECISION_VARIABLE");
    await expect(decision).toContainText("RESPONSE_TIME");
    await expect(decision).not.toContainText("{");
    await expect(panel.getByTestId("run-trial-deltas")).toHaveText("Show change from previous trial");
    // The Results table names the ports (B1).
    await panel.getByTestId("run-results-table-toggle").click();
    await expect(panel.getByTestId("run-results-table-name").first()).toBeVisible();
    // Debugger snapshots is now "Every node, every step", still folded.
    await expect(panel.getByTestId("run-every-step-toggle")).toContainText("Every node, every step");

    // Step through: the trace bar appears and card 1 is current, at timestep 1.
    await panel.getByTestId("run-step-through").click();
    await expect(page.getByTestId("trace-bar")).toBeVisible();
    await expect(card1).toHaveAttribute("data-active", "true");
    await expect(card1.getByTestId("run-trial-step-chip")).toHaveText(/^● Timestep 1 of \d+ in this trial$/);
    await page.getByTestId("trace-next-step").click();
    await expect(card1.getByTestId("run-trial-step-chip")).toHaveText(/^● Timestep 2 of \d+ in this trial$/);
    // And back to the finished results, which stay.
    await panel.getByTestId("run-stop-stepping").click();
    await expect(page.getByTestId("trace-bar")).toHaveCount(0);
    await expect(card1).toHaveAttribute("data-active", "false");
    await expect(card1).toBeVisible();

    // Grid: one row per trial, port names under the node names, the Results
    // table gone, and a row opens its card.
    await showResultsAs(page, "grid");
    const grid = panel.getByTestId("run-results-grid");
    await expect(grid).toBeVisible();
    await expect(panel.getByTestId("run-results-table-toggle")).toHaveCount(0);
    await expect(panel.locator('[data-testid^="run-trial-card-"]')).toHaveCount(0);
    await expect(grid.getByTestId("run-grid-row-1")).toBeVisible();
    await expect(grid.getByTestId("run-grid-row-2")).toBeVisible();
    await expect(grid.locator('[data-testid="run-grid-node-header"][data-node="decision"]')).toBeVisible();
    await expect(grid.getByTestId("run-grid-port-header").filter({ hasText: "DECISION_VARIABLE" })).toBeVisible();
    await expect(grid.getByTestId("run-grid-port-header").filter({ hasText: "RESPONSE_TIME" })).toBeVisible();
    // Internal nodes come through Columns.
    await expect(grid.locator('[data-testid="run-grid-node-header"][data-node="color_hidden"]')).toHaveCount(0);
    await grid.getByTestId("run-grid-columns").click();
    await grid.getByTestId("run-grid-column-out:color_hidden").check();
    await expect(grid.locator('[data-testid="run-grid-node-header"][data-node="color_hidden"]')).toBeVisible();

    await grid.getByTestId("run-grid-open-2").click();
    const opened = grid.getByTestId("run-grid-card-2");
    await expect(opened.getByTestId("run-trial-card-2")).toBeVisible();
    await expect(opened.getByTestId("run-trial-inputs-heading")).toHaveText("Inputs given");

    // Back to cards: the stack of cards and the Results table return.
    await showResultsAs(page, "cards");
    await expect(panel.getByTestId("run-trial-card-1")).toBeVisible();
    await expect(panel.getByTestId("run-results-table-toggle")).toBeVisible();
  });
});
