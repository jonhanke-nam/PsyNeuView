/**
 * A stopped training keeps what it learned, and can be undone (#882); Learn
 * has its own time limit, beside Run's.
 *
 * Hebbian Learning trains for many epochs; once a few have finished it is
 * stopped. The Learning section says how many epochs finished and that
 * their weights are kept; the weights line says learned, and offers "Go
 * back to the weights before this learning", which puts the code's weights
 * back. Settings ▸ General ▸ Running models has "Stop learning after"
 * [10] minutes.
 */
import { mutatingTest as test, expect } from "./test-base";

test.use({ viewport: { width: 1600, height: 1000 } });

test("a stopped training keeps the weights of its finished epochs; Go back undoes it; Learn's own limit", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("file-menu-open").click();
  await page.getByText("Hebbian Learning", { exact: true }).click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("tab-execution").click();
  const panel = page.getByTestId("panel-execution");
  const learn = panel.getByTestId("execution-learn");
  await expect(learn).toBeEnabled({ timeout: 30_000 });
  await expect(panel.getByTestId("learn-weights-status")).toHaveText("Weights: as written in the code");

  await panel.getByTestId("learn-epochs").fill("100000");
  const submitted = page.waitForResponse((r) => r.url().endsWith("/api/jobs") && r.request().method() === "POST");
  await learn.click();
  const job = await (await submitted).json();
  // A few epochs, then Stop (what Stop learning and ⌘. send).
  await expect
    .poll(async () => (await (await page.request.get(`/api/jobs/${job.id}`)).json()).progress.length, { timeout: 90_000 })
    .toBeGreaterThanOrEqual(3);
  expect((await page.request.delete(`/api/jobs/${job.id}`)).ok()).toBe(true);

  const stopped = panel.getByTestId("learn-stopped");
  await expect(stopped).toHaveText(/^Learning stopped after \d+ of 100000 epochs; the weights from those are kept\.$/, {
    timeout: 30_000,
  });
  await expect(panel.getByTestId("learn-weights-status")).toHaveText(/^Weights: learned \(\d+ epochs?\)$/);

  // Go back to the weights before this learning: the code's.
  await panel.getByTestId("learn-weights-go-back").click();
  await expect(panel.getByTestId("learn-weights-status")).toHaveText("Weights: as written in the code");
  await expect(panel.getByTestId("learn-weights-go-back")).toHaveCount(0);

  // Learn's own limit, beside Run's.
  await page.getByTestId("settings-button").click();
  await page.getByTestId("settings-section-general").click();
  await expect(page.getByTestId("setting-run-time-limit")).toHaveValue("120");
  await expect(page.getByTestId("setting-learn-time-limit")).toHaveValue("10");
});
