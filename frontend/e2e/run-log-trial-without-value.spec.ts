/**
 * A run whose log has a trial with no value doesn't crash the page (#514).
 *
 * Botvinick's run once came back with `"RESPONSE": {"trials": [], "values":
 * [null]}`: a log entry from a context the run never executed in. The
 * trial-by-trial chart read `null[0]` and the whole page fell to "Something
 * went wrong". Here the run's reply is changed on its way to the page: one
 * node's log holds only a trial with no value, another has one such trial
 * among real ones. The page must show the run, draw no made-up values, and
 * say the first node was not exercised.
 */
import { mutatingTest as test, expect, clickCanvasNode } from "./test-base";

test.describe("a run's log with a trial that has no value (#514)", { tag: "@ci" }, () => {
  test("the results, chart and trajectory show it without crashing", async ({ page }) => {
    test.setTimeout(120_000);
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(e.stack || String(e)));

    let emptied = "";
    let gapped = "";
    await page.route("**/api/model/run", async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      const names = Object.keys(data.logs ?? {});
      emptied = names[0];
      gapped = names[1];
      data.logs[emptied] = { trials: [], values: [null] };
      const g = data.logs[gapped];
      g.values = [null, ...g.values.slice(1)];
      await route.fulfill({ response, json: data });
    });

    await page.goto("/");
    await page.getByTestId("open-menu").click();
    // The catalogs are in File ▸ Open (#712).
    await page.getByTestId("file-menu-open").click();
    await page.getByRole("button", { name: "Simple Stroop", exact: true }).click();
    await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 30_000 });

    await page.getByTestId("tab-run").click();
    const ran = page.waitForResponse((r) => r.url().endsWith("/api/model/run"), { timeout: 60_000 });
    await page.getByRole("button", { name: /Run Model/ }).click();
    await ran;

    const panel = page.getByTestId("run-panel");
    await expect(panel.getByTestId("run-trial-header").first()).toBeVisible({ timeout: 30_000 });
    await panel.getByText("Trial-by-trial line charts").click();
    await expect(panel.locator(".js-plotly-plot").first()).toBeVisible({ timeout: 30_000 });
    expect(await page.getByTestId("error-boundary-fallback").count()).toBe(0);

    // The node whose log has no value: not exercised, not a line of zeros.
    await clickCanvasNode(page, emptied);
    await page.getByTestId("tab-inspector").click();
    await expect(page.getByText("This node was not exercised by the most recent run.")).toBeVisible();
    // The node with one trial missing: its trajectory counts only the trials it has.
    await clickCanvasNode(page, gapped);
    const card = page.getByTestId("trajectory-card");
    await expect(card).toBeVisible();
    expect(await page.getByTestId("error-boundary-fallback").count()).toBe(0);
    expect(pageErrors).toEqual([]);
  });
});
