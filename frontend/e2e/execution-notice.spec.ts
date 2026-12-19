/**
 * The running-status notice (#882).
 *
 * 1. A run that never ends (Stroop — Basic with an all-zero trial), under a
 *    10-second limit: the notice shows what runs, the time so far, the limit
 *    and Stop, and stays in view when the tab changes. Near the limit it asks;
 *    Keep going adds 10 s. Asked again and left unanswered, the run stops at
 *    the new limit, keeping its finished trial, and the notice says so.
 * 2. Run the rest: a stopped run whose rest can run on its own (the stop is
 *    answered here) offers it; it runs only the unfinished trials, and the
 *    results say they are the rest.
 * 3. Learn: the notice shows the training's own limit; Keep going and Stop
 *    now work from it, and a stopped training says what it kept. The job API
 *    is answered here, so nothing trains for long.
 * 4. Its settings (#906): the timer ticks in tenths of a second; a run that
 *    finishes sooner than Show "Finished" for runs of at least ends quietly;
 *    set to 0 and with tenths off, the same run says "Finished" and the timer
 *    reads whole seconds. (2. is a stop at its limit after 3 s, under the
 *    default 5 s: a stop always shows.)
 *
 * Every limit is short and every run is stopped, except 4.'s, which finish.
 */
import { mutatingTest as test, expect, openExecution } from "./test-base";
import type { Locator, Page } from "@playwright/test";
import { copyFileSync, mkdtempSync, realpathSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const REF = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../backend/reference_models");
const NODES = ["color_input", "word_input", "task_input"];

async function loadStroop(page: Page) {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "notice882-"));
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

/** Settings ▸ Appearance ▸ Execution notice (#906), changed through its controls. */
async function noticeSettings(page: Page, change: (settings: Locator) => Promise<void>) {
  await page.getByTestId("settings-button").click();
  const settings = page.getByTestId("settings-panel");
  await expect(settings).toBeVisible();
  await page.getByTestId("settings-section-appearance").click();
  await change(settings);
  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);
}

test.describe("the running-status notice (#882)", { tag: "@ci" }, () => {
  test("shows a run's time, limit and Stop across tabs; asks near the limit; an unanswered run stops there", async ({ page }) => {
    test.setTimeout(180_000);
    await loadStroop(page);
    await openExecution(page);
    const panel = page.getByTestId("run-panel");
    const trials = await panel.locator('[data-testid^="run-trial-input-color_input-"]').count();
    // The last trial all zeros: the decision never reaches its threshold.
    for (const n of NODES) await panel.getByTestId(`run-trial-input-${n}-${trials}`).fill("[0, 0]");
    expect((await page.request.post("/api/settings/run-time-limit", { data: { seconds: 10 } })).ok()).toBe(true);
    try {
      await panel.getByTestId("execution-run").click();
      const notice = page.getByTestId("execution-notice");
      await expect(notice).toBeVisible({ timeout: 15_000 });
      await expect(notice.getByTestId("execution-notice-title")).toHaveText(/^Running /);
      await expect(notice.getByTestId("execution-notice-elapsed")).toContainText("so far");
      await expect(notice.getByTestId("execution-notice-limit")).toContainText("Stops at 10 s unless you keep going.");
      await expect(notice.getByTestId("execution-notice-stop")).toBeVisible();
      await expect(panel.getByTestId("run-elapsed")).toContainText("of 10 s");

      // It stays in view on another tab.
      await page.getByTestId("tab-inspector").click();
      await expect(notice).toBeVisible();

      // Near the limit it asks; Keep going adds the setting's 10 s.
      await expect(notice.getByTestId("execution-notice-ask")).toContainText("close to its 10 s limit", { timeout: 15_000 });
      await notice.getByTestId("execution-notice-keep-going").click();
      await expect(notice.getByTestId("execution-notice-limit")).toContainText("Stops at 20 s unless you keep going.");
      await expect(notice.getByTestId("execution-notice-ask")).toHaveCount(0);

      // Asked again, and nobody answers: it stops at 20 s, keeping its finished trials.
      await expect(notice.getByTestId("execution-notice-ask")).toBeVisible({ timeout: 20_000 });
      await expect(notice).toHaveAttribute("data-outcome", "limit", { timeout: 30_000 });
      await expect(notice.getByTestId("execution-notice-summary")).toContainText(
        `Stopped at the 20-second limit at`,
      );
      await expect(notice.getByTestId("execution-notice-summary")).toContainText(`${trials - 1} of ${trials} trials finished.`);

      await openExecution(page);
      const stopped = panel.getByTestId("run-stopped");
      await expect(stopped).toContainText(`Stopped at the 20-second limit for a run, during trial ${trials} of ${trials}`);
      await expect(stopped.getByTestId("run-partial-results")).toBeVisible();
      await expect(stopped.getByTestId("run-rest")).toBeVisible();
    } finally {
      await page.request.post("/api/settings/run-time-limit", { data: { seconds: 120 } });
    }
  });

  test("Run the rest runs only the unfinished trials, when they can run on their own", async ({ page }) => {
    test.setTimeout(120_000);
    await loadStroop(page);
    await openExecution(page);
    const panel = page.getByTestId("run-panel");
    const trials = await panel.locator('[data-testid^="run-trial-input-color_input-"]').count();
    expect(trials).toBeGreaterThan(1);
    // The first run is answered here: stopped at its limit with one trial left,
    // which can run on its own. The second (the rest) goes to the server.
    let calls = 0;
    let restBody: { inputs: Record<string, unknown[]> } | null = null;
    await page.route("**/api/model/run", async (route) => {
      calls += 1;
      if (calls === 1) {
        await new Promise((r) => setTimeout(r, 3000)); // long enough for the notice to show
        return route.fulfill({
          status: 422,
          json: {
            detail: {
              message: `Stopped at the 2-minute limit for a run, during trial ${trials} of ${trials}; ${trials - 1} of ${trials} trials finished.`,
              run_stopped: "time",
              trial: trials,
              total: trials,
              time_limit: 120,
              partialResults: Array.from({ length: trials - 1 }, (_, i) => ({ trial: i, output: [[i]] })),
              rest: { from: trials, total: trials, safe: true, why: null },
            },
          },
        });
      }
      restBody = route.request().postDataJSON();
      return route.continue();
    });
    await panel.getByTestId("execution-run").click();
    const notice = page.getByTestId("execution-notice");
    await expect(notice).toHaveAttribute("data-outcome", "limit", { timeout: 30_000 });
    await expect(notice.getByTestId("execution-notice-run-rest")).toBeVisible();
    await expect(panel.getByTestId("run-rest-button")).toHaveText(`Run the rest (trials ${trials}–${trials})`);
    await notice.getByTestId("execution-notice-run-rest").click();
    await expect(panel.getByTestId("run-rest-note")).toContainText(`its trials ${trials}–${trials}`, { timeout: 60_000 });
    expect(calls).toBe(2);
    for (const n of NODES) expect(restBody!.inputs[n]).toHaveLength(1);
  });

  test("Learn: its own limit, Keep going and Stop now, and what a stopped training kept", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/");
    await page.getByTestId("open-menu").click();
    await page.getByTestId("file-menu-open").click();
    await page.getByText("Hebbian Learning", { exact: true }).click();
    await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("tab-execution").click();
    const panel = page.getByTestId("panel-execution");
    const learn = panel.getByTestId("execution-learn");
    await expect(learn).toBeEnabled({ timeout: 30_000 });

    let release!: () => void;
    const stopped = new Promise<void>((r) => (release = r));
    await page.route("**/api/jobs", (route) =>
      route.request().method() === "POST"
        ? route.fulfill({ json: { id: "job882", kind: "learn", status: "queued", progress: [], limit: 4 } })
        : route.continue(),
    );
    await page.route("**/api/jobs/job882/extend", (route) => route.fulfill({ json: { id: "job882", status: "running", limit: 8 } }));
    await page.route("**/api/jobs/job882/events", async (route) => {
      await stopped;
      await route.fulfill({
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
        body: 'data: {"type":"progress","epoch":2,"epochs":100,"loss":0.5}\n\ndata: {"type":"done"}\n\n',
      });
    });
    await page.route("**/api/jobs/job882", (route) => {
      if (route.request().method() === "DELETE") {
        release();
        return route.fulfill({ json: { id: "job882", status: "running" } });
      }
      return route.fulfill({
        json: {
          id: "job882",
          status: "done",
          progress: [],
          result: { epochs: 2, epochLosses: [0.6, 0.5], finalLoss: 0.5, stopped: { epochsFinished: 2, epochs: 100, reason: "stopped", limit: 8 } },
        },
      });
    });

    await learn.click();
    const notice = page.getByTestId("execution-notice");
    await expect(notice).toBeVisible({ timeout: 15_000 });
    await expect(notice.getByTestId("execution-notice-title")).toHaveText(/^Learning /);
    await expect(notice.getByTestId("execution-notice-limit")).toContainText("Stops at 4 s unless you keep going.");
    await expect(notice.getByTestId("execution-notice-ask")).toBeVisible({ timeout: 10_000 });
    await notice.getByTestId("execution-notice-keep-going").click();
    await expect(notice.getByTestId("execution-notice-limit")).toContainText("Stops at 8 s unless you keep going.");
    await expect(notice.getByTestId("execution-notice-ask")).toBeVisible({ timeout: 10_000 });
    await notice.getByTestId("execution-notice-stop-now").click();
    await expect(notice).toHaveAttribute("data-outcome", "stopped", { timeout: 30_000 });
    await expect(notice.getByTestId("execution-notice-summary")).toContainText("2 of 100 epochs finished.");
    await expect(notice.getByTestId("execution-notice-note")).toContainText("The weights from those epochs are kept.");
    await expect(panel.getByTestId("learn-stopped")).toHaveText("Learning stopped after 2 of 100 epochs; the weights from those are kept.");
  });

  test("its settings: tenths of a second, quick runs end quietly, and 0 reports every run (#906)", async ({ page }) => {
    test.setTimeout(180_000);
    await loadStroop(page);
    await openExecution(page);
    const panel = page.getByTestId("run-panel");
    // Each run is held 2 s before it reaches the server, so the notice shows while it goes.
    await page.route("**/api/model/run", async (route) => {
      await new Promise((r) => setTimeout(r, 2000));
      await route.continue();
    });
    const notice = page.getByTestId("execution-notice");

    // "Finished" only for runs of a minute or more: this one ends quietly.
    await noticeSettings(page, async (settings) => {
      await expect(settings.getByTestId("setting-execution-notice-tenths")).toBeChecked(); // the default
      await expect(settings.getByTestId("setting-execution-notice-finished-min")).toHaveValue("5");
      await settings.getByTestId("setting-execution-notice-finished-min").fill("60");
      await settings.getByTestId("setting-execution-notice-finished-min").blur();
    });
    await panel.getByTestId("execution-run").click();
    await expect(notice).toBeVisible({ timeout: 15_000 });
    await expect(notice.getByTestId("execution-notice-elapsed")).toHaveText(/^\d+\.\d s so far/);
    await expect(panel.getByTestId("run-elapsed")).toHaveCount(0, { timeout: 90_000 }); // finished
    await expect(notice).toHaveCount(0);

    // Every run reported, timer in whole seconds.
    await noticeSettings(page, async (settings) => {
      await settings.getByTestId("setting-execution-notice-finished-min").fill("0");
      await settings.getByTestId("setting-execution-notice-finished-min").blur();
      await settings.getByTestId("setting-execution-notice-tenths").uncheck();
    });
    await panel.getByTestId("execution-run").click();
    await expect(notice).toBeVisible({ timeout: 15_000 });
    await expect(notice.getByTestId("execution-notice-elapsed")).toHaveText(/^\d+ s so far/);
    await expect(notice).toHaveAttribute("data-outcome", "finished", { timeout: 90_000 });
    await expect(notice.getByTestId("execution-notice-summary")).toContainText("Finished at");
  });
});
