/**
 * A run that never finishes can be stopped, and the next run works (#681).
 *
 * On Stroop — Basic, an all-zero trial never ends: the decision DDM gets no
 * drift, so it never reaches its threshold. "+ Add trial" now copies the last
 * trial instead of appending zeros; the zeros are typed in here. Run, then:
 * Stop run (the Run button, turned into Stop while it runs, #882) ends the run, and the Run tab says it was stopped during
 * the added trial, with the finished trials' outputs kept; ⌘. (Ctrl+. elsewhere) stops the next
 * one; after 10 seconds the status bar says "Still running" with Stop, which
 * stops it too; and a 10-second time limit stops it, saying which trial and
 * why. Then, with the added trial fixed, a run finishes: a fresh engine, not
 * one left waiting behind the stuck run. Last, a reload during a stuck run
 * stops it, so the model opens again at once.
 *
 * STUCK681_SHOTS=<dir> also saves the numbered review screenshots there.
 */
import { mutatingTest as test, expect, openExecution } from "./test-base";
import { copyFileSync, mkdtempSync, realpathSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";
import { modLabel } from "./hostPlatform";

type Page = import("@playwright/test").Page;
type Locator = import("@playwright/test").Locator;

const REF = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../backend/reference_models");
const SHOTS = process.env.STUCK681_SHOTS;
const NODES = ["color_input", "word_input", "task_input"];

if (SHOTS) test.use({ viewport: { width: 1200, height: 800 } });

async function shot(page: Page, name: string, target?: Locator) {
  if (!SHOTS) return;
  const file = path.join(SHOTS, `${name}.png`);
  if (target) await target.screenshot({ path: file });
  else await page.screenshot({ path: file });
}

async function loadStroop(page: Page) {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "stuck681-"));
  for (const f of ["stroop_reference_basic.py", "stroop_reference_basic.elements.yaml", "stroop_reference_basic.pnlview.json"]) {
    copyFileSync(path.join(REF, f), path.join(dir, f));
  }
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(path.join(dir, "stroop_reference_basic.py"));
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__edge").first()).toBeVisible({ timeout: 60_000 });
}

/** Start a run and wait until it is stuck on its last trial, with Run turned into Stop run (#882). */
async function startRun(panel: Locator, trials: number) {
  const run = panel.getByTestId("execution-run");
  await run.click();
  await expect(run).toHaveText("Stop run", { timeout: 30_000 });
  // Its tooltip names this machine's Stop key: ⌘. on a Mac, Ctrl+. on Linux CI.
  await expect(run).toHaveAttribute("data-tip", `Stop the run (${modLabel(".")})`);
  await expect(panel.getByTestId("run-trial-progress-live")).toHaveText(
    `Trial ${trials - 1} of ${trials} finished`, { timeout: 30_000 });
}

/** The run was stopped during its last trial, keeping the ones before. */
async function expectStopped(panel: Locator, trials: number) {
  const alert = panel.getByRole("alert");
  await expect(alert).toContainText(`The run was stopped during trial ${trials} of ${trials}.`, { timeout: 20_000 });
  const kept = alert.getByTestId("run-partial-results");
  await expect(kept).toContainText(`${trials - 1 === 1 ? "1 trial" : `${trials - 1} trials`} finished before it stopped`);
  await expect(kept).toContainText(`Trial ${trials - 1}:`);
  await expect(panel.getByTestId("execution-run")).toHaveText("Run");
}

// The limit is the backend's, shared by the shard's tests and this test's
// retry: put it back however the test ends.
test.afterEach(async ({ page }) => {
  await page.request.post("/api/settings/run-time-limit", { data: { seconds: 120 } }).catch(() => {});
});

test("Add trial copies the last trial; Stop run, ⌘. and Still running's Stop and the time limit end a run that never finishes, and the next run works", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(180_000);
  await loadStroop(page);
  await openExecution(page);
  const panel = page.getByTestId("run-panel");
  await expect(panel.getByTestId("execution-run")).toBeVisible();
  // The model's own trials; the one added is the next.
  const had = await panel.locator('[data-testid^="run-trial-input-color_input-"]').count();
  expect(had).toBeGreaterThan(0);
  const added = had + 1;

  // + Add trial copies the last trial, not zeros.
  const last = await Promise.all(NODES.map((n) => panel.getByTestId(`run-trial-input-${n}-${had}`).inputValue()));
  await panel.getByRole("button", { name: "+ Add trial" }).click();
  for (const [i, n] of NODES.entries()) {
    await expect(panel.getByTestId(`run-trial-input-${n}-${added}`)).toHaveValue(last[i]);
  }
  await shot(page, "01-add-trial-copies-the-last", panel);

  // An all-zero last trial: the decision never reaches its threshold.
  for (const n of NODES) await panel.getByTestId(`run-trial-input-${n}-${added}`).fill("[0, 0]");

  // 1. Stop run: the Run button itself, while it runs (#882).
  await startRun(panel, added);
  await expect(panel.getByTestId("run-stop")).toHaveCount(0); // no separate Stop any more
  await shot(page, "02-running-with-stop", panel);
  await panel.getByTestId("execution-run").click();
  await expectStopped(panel, added);
  await shot(page, "03-stopped-finished-trials-kept", panel);

  // 2. ⌘. (Ctrl+. elsewhere), from anywhere on the page.
  await startRun(panel, added);
  await page.keyboard.press("ControlOrMeta+.");
  await expectStopped(panel, added);

  // 3. After 10 seconds the status bar says it is still running, with Stop.
  await startRun(panel, added);
  const cancel = page.getByTestId("status-cancel-run");
  await expect(cancel).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("status-message")).toHaveText("Still running the model…");
  await expect(cancel).toHaveText("Stop");
  await shot(page, "04-still-running-with-cancel");
  await cancel.click();
  await expectStopped(panel, added);

  // 4. The time limit (Settings ▸ General ▸ Running models) stops it and
  //    says which trial and why.
  // Long enough for the finished trials on a slow runner: at 5 seconds CI
  // once stopped the run during trial 5, before the stuck one.
  expect((await page.request.post("/api/settings/run-time-limit", { data: { seconds: 10 } })).ok()).toBe(true);
  await startRun(panel, added);
  const alert = panel.getByRole("alert");
  await expect(alert).toContainText(`Stopped at the 10-second limit for a run, during trial ${added} of ${added}; ${had} of ${added} trials finished.`, { timeout: 30_000 });
  await expect(alert).toContainText(`Every input on trial ${added} is zero.`);
  await expect(alert).toContainText("'decision' (a DDM) keeps going until its evidence reaches its threshold of 100.");
  await shot(page, "05-time-limit-says-which-trial-and-why", panel);
  expect((await page.request.post("/api/settings/run-time-limit", { data: { seconds: 120 } })).ok()).toBe(true);

  // The next run, with the added trial fixed, finishes: the engine isn't stuck.
  for (const [i, n] of NODES.entries()) await panel.getByTestId(`run-trial-input-${n}-${added}`).fill(last[i]);
  await panel.getByTestId("execution-run").click();
  await expect(panel.getByText(`Results (${added} trials)`)).toBeVisible({ timeout: 60_000 });
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await shot(page, "06-next-run-finishes", panel);

  // 5. A reload during a stuck run stops it: opening the model again isn't
  //    left waiting behind it until the 120-second limit.
  for (const n of NODES) await panel.getByTestId(`run-trial-input-${n}-${added}`).fill("[0, 0]");
  await startRun(panel, added);
  await page.reload();
  const reopened = Date.now();
  await loadStroop(page);
  expect(Date.now() - reopened).toBeLessThan(60_000);
});
