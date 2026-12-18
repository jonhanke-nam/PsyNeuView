/**
 * Run and Learn lock each other both ways (#880). While Learn is training,
 * Run is grayed out and says why; while a run is going, Learn is grayed out
 * and says how to stop it. Each is held in flight by holding its request, so
 * the test doesn't depend on how long the model takes.
 */
import type { Page, Route } from "@playwright/test";
import { readOnlyTest as test, expect } from "./test-base";
import { modLabel } from "./hostPlatform";

test.use({ viewport: { width: 1600, height: 1000 } });

async function openDemo(page: Page, label: string) {
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("file-menu-open").click();
  await page.getByText(label, { exact: true }).click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("tab-execution").click();
}

/** Hold the first POST to `url` until `release` is called. */
async function hold(page: Page, url: string) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let held = false;
  await page.route(url, async (route: Route) => {
    if (route.request().method() !== "POST" || held) return route.continue();
    held = true;
    await gate;
    await route.continue();
  });
  return () => release();
}

test.describe("Run and Learn lock each other (#880)", { tag: "@ci" }, () => {
  test("Run waits while Learn trains; Learn waits while a run goes", async ({ page }) => {
    test.setTimeout(180_000);
    await openDemo(page, "Hebbian Learning");
    const panel = page.getByTestId("panel-execution");
    const run = panel.getByTestId("execution-run");
    const learn = panel.getByTestId("execution-learn");
    await expect(learn).toBeEnabled({ timeout: 30_000 });

    // Learning: Run is grayed out, and says why.
    const releaseLearn = await hold(page, "**/api/jobs");
    await learn.click();
    await expect(panel.getByTestId("learn-cancel")).toBeVisible();
    await expect(run).toBeDisabled();
    await expect(run).toHaveAttribute(
      "data-tip",
      "Learning in progress. Run will use the new weights when it finishes. Cancel it beside Learn.",
    );
    releaseLearn();
    await expect(panel.getByText(/Training complete/i)).toBeVisible({ timeout: 120_000 });
    await expect(run).toBeEnabled();

    // A run: Learn is grayed out, and says how to stop it.
    const releaseRun = await hold(page, "**/api/model/run");
    await run.click();
    await expect(panel.getByTestId("run-stop")).toBeVisible();
    await expect(learn).toBeDisabled();
    await expect(learn).toHaveAttribute("data-tip", `A run is in progress. Stop it beside Reset, or with ${modLabel(".")}`);
    releaseRun();
    await expect(panel.getByTestId("run-results-column")).toBeVisible({ timeout: 60_000 });
    await expect(learn).toBeEnabled();
  });
});
