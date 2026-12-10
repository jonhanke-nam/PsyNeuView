/**
 * Learned weights persist, and can be saved and reopened (#672).
 *
 * In PsyNeuLink a run after learn() uses the learned weights. On the XOR
 * Learning demo: Learn, and the Learn and Run tabs say "Weights: learned";
 * Run gives the trained answers. Save trained weights, reopen the demo (which
 * starts it from its code again) and the strip asks: Use trained weights
 * gives the trained answers again, exactly; Start from the code's weights
 * gives the untrained ones.
 */
import { mutatingTest as test, expect } from "./test-base";
import type { Page } from "@playwright/test";

// Screenshots for review go to PNV_SCREENSHOT_DIR when it is set.
const SHOTS = process.env.PNV_SCREENSHOT_DIR;
async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

async function openXor(page: Page) {
  await page.getByTestId("open-menu").click();
  await page.getByTestId("file-menu-open").click(); // the catalogs are in File ▸ Open (#712)
  await page.getByRole("button", { name: "XOR Learning", exact: true }).click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("status-bar")).toHaveCount(0, { timeout: 30_000 });
}

async function runOutputs(page: Page): Promise<{ outputs: number[]; inUse: string }> {
  await page.getByTestId("tab-run").click();
  const panel = page.getByTestId("run-panel");
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/api/model/run") && r.request().method() === "POST", { timeout: 60_000 }),
    panel.getByRole("button", { name: /Run Model/ }).click(),
  ]);
  expect(response.ok()).toBe(true);
  const data = (await response.json()) as { results: { output: number[][] }[]; weights: { inUse: string } };
  return { outputs: data.results.map((t) => t.output.flat()[0]), inUse: data.weights.inUse };
}

test("Learn, Run, save the weights, reopen and use them", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/");
  await openXor(page);

  const untrained = await runOutputs(page);
  expect(untrained.inUse).toBe("code");
  await expect(page.getByTestId("run-weights-status")).toHaveText("Weights: as written in the code");
  // Every output starts near 1 (the demo's seeded weights).
  for (const o of untrained.outputs) expect(o).toBeGreaterThan(0.9);

  await page.getByText("Learn", { exact: true }).first().click();
  await expect(page.getByTestId("learn-weights-status")).toHaveText("Weights: as written in the code");
  await page.getByTestId("learn-epochs").fill("60");
  await page.locator("label", { hasText: /^Learning rate/ }).locator("input").fill("3");
  await page.getByRole("button", { name: /Start Learning/i }).click();
  await expect(page.getByText(/Training complete/i)).toBeVisible({ timeout: 120_000 });
  await expect(page.getByTestId("learn-weights-status")).toHaveText("Weights: learned (60 epochs)");
  await shot(page, "1-learn-tab-weights-learned");
  // What the weights were computed from (#674): changing the learning settings
  // afterwards is said, and changing them back makes it current again.
  await expect(page.getByTestId("learn-weights-since")).toHaveCount(0);
  await page.getByTestId("learn-epochs").fill("61");
  await expect(page.getByTestId("learn-weights-since")).toHaveText("· since this training, the learning settings changed");
  await page.getByTestId("learn-epochs").fill("60");
  await expect(page.getByTestId("learn-weights-since")).toHaveCount(0);

  // A Run after the Learn uses the learned weights.
  const trained = await runOutputs(page);
  expect(trained.inUse).toBe("learned");
  await expect(page.getByTestId("run-weights-status")).toHaveText("Weights: learned (60 epochs)");
  // The same inputs give other answers: the trained ones.
  expect(trained.outputs.length).toBe(untrained.outputs.length);
  expect(Math.max(...trained.outputs.map((o, i) => Math.abs(o - untrained.outputs[i])))).toBeGreaterThan(0.05);
  await shot(page, "2-run-tab-weights-learned");

  await page.getByText("Learn", { exact: true }).first().click();
  await page.getByTestId("learn-weights-save").click();
  await expect(page.getByText(/Saved the trained weights to xor_learning\.weights\.yaml/)).toBeVisible();

  // Reopening the demo starts it from its code; the saved weights are offered.
  await openXor(page);
  await expect(page.getByTestId("saved-weights-message")).toContainText("(60 epochs)");
  await shot(page, "3-saved-weights-offer");
  await page.getByTestId("saved-weights-use").click();
  await expect(page.getByTestId("saved-weights-notice")).toHaveCount(0);
  const reopened = await runOutputs(page);
  expect(reopened.inUse).toBe("saved");
  await expect(page.getByTestId("run-weights-status")).toHaveText("Weights: trained, from the saved file (60 epochs)");
  expect(reopened.outputs).toEqual(trained.outputs);
  await shot(page, "4-run-with-saved-weights");

  // Reset goes back to the code's weights.
  await page.getByTestId("run-weights-reset").click();
  await expect(page.getByTestId("run-weights-status")).toHaveText("Weights: as written in the code");

  // Reopened again, Start from the code's weights gives the untrained answers.
  await openXor(page);
  await page.getByTestId("saved-weights-code").click();
  await expect(page.getByTestId("saved-weights-notice")).toHaveCount(0);
  const fromCode = await runOutputs(page);
  expect(fromCode.inUse).toBe("code");
  expect(fromCode.outputs).toEqual(untrained.outputs);
});
