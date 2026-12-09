/**
 * A Learn that diverges says so, and stops waiting (#683).
 *
 * XOR with a Linear output (backend/tests/fixtures/xor_diverging.py) and a
 * learning rate far too large: the loss grows to infinity within a few
 * epochs. NaN and infinity have no JSON form, so the job status used to be a
 * 500 and the Learn tab waited forever. Now the tab shows where training
 * diverged and what to try, with the chart up to that epoch. (The model
 * trains through its learning pathway, so the chart measures the error at
 * the target rather than a PyTorch loss, #997.)
 */
import { mutatingTest as test, expect } from "./test-base";
import { copyFileSync, mkdtempSync, realpathSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../backend/tests/fixtures");

test("a Learn that diverges shows the epoch and the chart up to it", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(150_000);
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "diverge683-"));
  const model = path.join(dir, "xor_diverging.py");
  copyFileSync(path.join(FIXTURES, "xor_diverging.py"), model);
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("status-bar")).toHaveCount(0, { timeout: 30_000 });

  await page.getByTestId("tab-learn").click();
  // The model's own training set: the four XOR conditions, 20 epochs.
  await expect(page.getByTestId("learn-training-set")).toHaveValue("xor_training");
  await page.getByPlaceholder("model default").fill("1e30");

  const statuses: number[] = [];
  page.on("response", (r) => {
    if (/\/api\/jobs\/[^/]+$/.test(r.url())) statuses.push(r.status());
  });
  await page.getByRole("button", { name: /Start Learning/i }).click();

  const message = page.getByTestId("learn-diverged");
  await expect(message).toBeVisible({ timeout: 120_000 });
  await expect(message).toHaveText(
    /^Training diverged at epoch (\d+) \(the error at target (became infinite|stopped being a number)\)\. Try a smaller learning rate\.$/,
  );
  await expect(page.getByText(/Training complete/i)).toHaveCount(0);
  expect(statuses.length).toBeGreaterThan(0);
  expect(statuses.every((s) => s === 200)).toBe(true);

  // The chart has a point for each epoch up to the one that diverged.
  const epoch = Number((await message.textContent())!.match(/epoch (\d+)/)![1]);
  expect(epoch).toBeGreaterThan(1);
  await expect(page.getByTestId("learn-metric-chart")).toBeVisible();
  const xs = await page.getByTestId("learn-metric-chart").locator(".js-plotly-plot").evaluate(
    (el: any) => el.data[0].x as number[],
  );
  expect(xs).toEqual(Array.from({ length: epoch }, (_, i) => i + 1));
  // Start Learning is free again: the tab isn't waiting.
  await expect(page.getByRole("button", { name: /Start Learning/i })).toBeEnabled();
});
