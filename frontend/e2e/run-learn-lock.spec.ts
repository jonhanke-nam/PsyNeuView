/**
 * Stop in place, and Run and Learn locking each other (#880, #882).
 *
 * The button you clicked stops what it started: while learning, Learn is
 * Stop learning; while a run is going, Run is Stop run. ⌘. (Ctrl+. off a
 * Mac) stops either. And while one is going the other is grayed out, its
 * tooltip pointing at the Stop button, and its shortcut (⌘Enter for Run)
 * does nothing.
 *
 * The training is the server's job API answered here (a job that runs until
 * it is stopped), and the run is held in flight by holding its request, so
 * nothing depends on how long the model takes and nothing runs away.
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

/** A training job that goes on until it is stopped (DELETE). Returns how
 *  many times it was stopped. */
async function endlessJob(page: Page) {
  const state = { stops: 0 };
  let stopped!: () => void;
  let gate = new Promise<void>((r) => (stopped = r));
  await page.route("**/api/jobs", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    gate = new Promise<void>((r) => (stopped = r));
    await route.fulfill({ json: { id: "job882", kind: "learn", status: "queued", progress: [] } });
  });
  await page.route("**/api/jobs/job882/events", async (route) => {
    await gate; // no events until it is stopped
    await route.fulfill({
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
      body: 'data: {"type":"canceled"}\n\n',
    });
  });
  await page.route("**/api/jobs/job882", async (route) => {
    if (route.request().method() === "DELETE") {
      state.stops += 1;
      stopped();
      return route.fulfill({ json: { id: "job882", status: "canceled" } });
    }
    return route.fulfill({ json: { id: "job882", status: "canceled", progress: [] } });
  });
  return state;
}

test.describe("Stop in place; Run and Learn lock each other (#880, #882)", { tag: "@ci" }, () => {
  test("Learn becomes Stop learning and Run waits; Run becomes Stop run and Learn waits; ⌘. stops learning", async ({ page }) => {
    test.setTimeout(180_000);
    await openDemo(page, "Hebbian Learning");
    const panel = page.getByTestId("panel-execution");
    const run = panel.getByTestId("execution-run");
    const learn = panel.getByTestId("execution-learn");
    await expect(learn).toBeEnabled({ timeout: 30_000 });
    const stop = modLabel(".");
    const job = await endlessJob(page);

    // Learning: Learn is Stop learning, there is no separate Cancel, and Run
    // is grayed out, pointing at Stop learning.
    await learn.click();
    await expect(learn).toHaveText("Stop learning");
    await expect(learn).toHaveAttribute("data-tip", `Stop the training (${stop})`);
    await expect(panel.getByTestId("learn-cancel")).toHaveCount(0);
    await expect(panel.getByTestId("learn-progress")).toBeVisible();
    await expect(run).toBeDisabled();
    await expect(run).toHaveAttribute(
      "data-tip",
      `Learning in progress. Run will use the new weights when it finishes. Stop it with Stop learning, or with ${stop}`,
    );
    // The Run shortcut (⌘Enter, #885) honours the lock too: no run starts,
    // and the training goes on. Clicking the page edge first, so the key
    // doesn't land on the focused Stop learning button.
    let runs = 0;
    const countRun = (r: { url(): string; method(): string }) => {
      if (r.method() === "POST" && r.url().includes("/api/model/run")) runs += 1;
    };
    page.on("request", countRun);
    await page.locator("body").click({ position: { x: 1, y: 1 } });
    await page.keyboard.press("ControlOrMeta+Enter");
    // Nothing to wait for when nothing happens: give a run time to start.
    await page.waitForTimeout(500);
    page.off("request", countRun);
    expect(runs).toBe(0);
    await expect(learn).toHaveText("Stop learning");
    expect(job.stops).toBe(0);

    // Stop learning stops it, in place.
    await learn.click();
    await expect(panel.getByText("Learning stopped.")).toBeVisible({ timeout: 30_000 });
    expect(job.stops).toBe(1);
    await expect(learn).toHaveText("Learn");
    await expect(run).toBeEnabled();

    // ⌘. (Ctrl+. off a Mac) stops it too.
    await learn.click();
    await expect(learn).toHaveText("Stop learning");
    await page.keyboard.press("ControlOrMeta+.");
    await expect(learn).toHaveText("Learn", { timeout: 30_000 });
    expect(job.stops).toBe(2);
    await page.unroute("**/api/jobs");

    // A run: Run is Stop run, and Learn is grayed out, pointing at it.
    const releaseRun = await hold(page, "**/api/model/run");
    await run.click();
    await expect(run).toHaveText("Stop run");
    await expect(panel.getByTestId("run-stop")).toHaveCount(0);
    await expect(learn).toBeDisabled();
    await expect(learn).toHaveAttribute("data-tip", `A run is in progress. Stop it with Stop run, or with ${stop}`);
    releaseRun();
    await expect(panel.getByTestId("run-results-column")).toBeVisible({ timeout: 60_000 });
    await expect(run).toHaveText("Run");
    await expect(learn).toBeEnabled();
  });
});
