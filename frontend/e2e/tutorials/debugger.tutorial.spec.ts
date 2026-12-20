/**
 * Tutorial capture + verification — "Stepping with the debugger" (#666, #662).
 *
 * Runs a model, steps through it, then exercises the Run Timestep bar and the
 * Run State panel.
 *
 * IMPORTANT source dependency: the fine-grained stepping features (value pills,
 * within-trial Run State, the within-trial timestep count) are driven by PsyNeuLink's
 * `_debugger` hook. A build *with* the hook (e.g. the jonhanke-dev fork) shows
 * live per-step state; a build *without* it still steps trial-to-trial but
 * shows a "no hook" message instead of within-trial values. This spec asserts
 * the hook-backed view AND that no missing-hook message is shown, so it only
 * passes on a hook-capable build — and the doc spells out the dependency.
 */
import { readOnlyTest as test, expect, openExecution } from "../test-base";
import { docsShot } from "../docsShots";

const shot = docsShot("tutorials/assets/debugger");

test.use({ viewport: { width: 1600, height: 1000 } });

test.describe("Tutorial: Stepping with the debugger", () => {
  test("a run exposes the Run Timestep bar and live Run State", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("open-menu").click();
    await page.getByTestId("file-menu-open").click(); // the catalogs are in File ▸ Open (#712)
    await page.getByText("Stroop — Basic").click();
    await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 30000 });

    await openExecution(page);
    await page.getByTestId("execution-run").click();
    // A run shows its finished results; Step through starts stepping (#611).
    await page.getByTestId("run-step-through").click({ timeout: 30000 });

    // The Run Timestep bar appears once stepping through a run starts (#609, #611).
    await expect(page.getByTestId("trace-bar-label")).toHaveText("Run Timestep", { timeout: 30000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: shot("01-trace-bar.png") });

    // Value pills: node output values shown on the canvas while stepping.
    await page.getByTestId("graph-canvas").screenshot({ path: shot("02-graph-values.png") });

    // Run State shows the current step's execution detail (hook-backed).
    await openExecution(page, "run-state");
    await expect(page.getByText("Run state — current step")).toBeVisible({ timeout: 30000 });
    // On a hook-capable build there is no "missing hook" notice.
    await expect(page.getByText(/doesn't (include|ship).*_debugger hook/i)).toHaveCount(0);
    await page.waitForTimeout(500);
    await page.screenshot({ path: shot("03-run-state.png") });
  });
});
