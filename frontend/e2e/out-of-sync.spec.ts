/**
 * Nothing left out of sync (#674): one test per edge of the dependency map
 * (`docs/design/dependencies.md`) that the run-derived views have.
 *
 * The owner's case first: run, then change the inputs or the trial set, and
 * every view computed from that run (the results with their trial cards and
 * Results table, Run State, the trace bar, the run badges and value pills on
 * the graph) is marked out of date: the old values stay, dimmed, with the
 * note "Out of date: the inputs changed since this run. Run again". Putting
 * the inputs back (Undo) makes every one of them current again.
 *
 * Code edits and Undo are covered by `stale-run-results.spec.ts` (#337); the
 * composition edge by `runStaleness.test.ts`.
 *
 * `PNV_674_SHOTS=<dir>` also saves screenshots for review.
 */
import { mutatingTest as test, expect, closePalette, openExecution } from "./test-base";
import type { Locator, Page } from "@playwright/test";
import path from "path";

const STROOP = "Stroop — Basic";
const INPUTS_TEXT = "Out of date: the inputs changed since this run.";
const SHOTS = process.env.PNV_674_SHOTS;

test.use({ viewport: { width: 1600, height: 1000 } });

async function openAndRun(page: Page): Promise<Locator> {
  await page.goto("/");
  await closePalette(page);
  await page.getByTestId("open-menu").click();
  // The catalogs are in File ▸ Open (#712).
  await page.getByTestId("file-menu-open").click();
  await page.getByRole("button", { name: STROOP, exact: true }).click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  const panel = page.getByTestId("run-panel");
  if (!(await panel.isVisible())) await openExecution(page);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/api/model/run") && r.ok(), { timeout: 60_000 }),
    panel.getByTestId("execution-run").click(),
  ]);
  await expect(panel.getByTestId("run-results-body")).toBeVisible({ timeout: 30_000 });
  // Step once, so the value pills and Run State have something to show. A
  // run shows its finished results; Step through starts stepping (#611).
  await page.getByTestId("run-step-through").click();
  await page.getByTestId("trace-next-step").click();
  return panel;
}

/** Every run-derived view, out of date (`true`) or current (`false`). */
async function expectRunViews(page: Page, panel: Locator, stale: boolean, because = "inputs") {
  const s = stale ? "true" : "false";
  await expect(panel.getByTestId("run-results-body")).toHaveAttribute("data-stale", s, { timeout: 10_000 });
  await expect(page.getByTestId("trace-bar")).toHaveAttribute("data-stale", s);
  // At least one run badge on the graph, and every one of them.
  const badges = page.locator('[data-testid^="run-badge-"]');
  await expect(badges.first()).toBeVisible();
  for (const badge of await badges.all()) await expect(badge).toHaveAttribute("data-stale", s);
  if (stale) {
    const note = panel.getByTestId("stale-results-warning");
    await expect(note).toBeVisible();
    await expect(note).toHaveAttribute("data-because", new RegExp(`^${because}`));
    await expect(note.getByRole("button", { name: "Run again" })).toBeVisible();
    await expect(page.getByTestId("trace-out-of-date")).toBeVisible();
    // The old values stay: dimmed, not deleted.
    await expect(panel.getByTestId("run-results-body")).toContainText("Per-trial values");
    await expect(page.getByTestId("trace-next-step")).toBeVisible();
  } else {
    await expect(panel.getByTestId("stale-results-warning")).toHaveCount(0);
    await expect(page.getByTestId("trace-out-of-date")).toHaveCount(0);
  }
}

test.describe("Nothing left out of sync (#674)", { tag: "@ci" }, () => {
  test("changing an input marks every run view out of date; changing it back makes them current", async ({ page }) => {
    test.setTimeout(180_000);
    const panel = await openAndRun(page);
    await expectRunViews(page, panel, false);

    const fields = panel.locator('[data-testid^="run-trial-input-"]:not([data-testid*="error"]):not([data-testid*="hint"])');
    const first = fields.first();
    const original = await first.inputValue();
    // Another trial's value has the same shape, so it is a valid change.
    let other = original;
    for (const f of await fields.all()) {
      const v = await f.inputValue();
      if (v !== original) {
        other = v;
        break;
      }
    }
    expect(other).not.toBe(original);
    await first.fill(other);

    await expectRunViews(page, panel, true);
    await expect(panel.getByTestId("stale-results-warning")).toContainText(INPUTS_TEXT);

    // Run State says so too.
    await openExecution(page, "run-state");
    const state = page.getByTestId("execution-run-state");
    await expect(state.getByTestId("run-state-out-of-date")).toContainText(INPUTS_TEXT);
    await expect(state.getByTestId("run-state-body")).toHaveAttribute("data-stale", "true");
    if (SHOTS) {
      await page.screenshot({ path: path.join(SHOTS, "01-inputs-changed-whole-window.png") });
      await state.screenshot({ path: path.join(SHOTS, "03-run-state-out-of-date.png") });
      await page.getByTestId("trace-bar").screenshot({ path: path.join(SHOTS, "04-trace-bar-out-of-date.png") });
    }

    // Back to the inputs that ran: everything is current again.
    await openExecution(page);
    await first.fill(original);
    await expectRunViews(page, panel, false);
    await expect(state.getByTestId("run-state-out-of-date")).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "05-inputs-back-current.png") });
  });

  test("removing a trial marks the run out of date; Undo makes it current", async ({ page }) => {
    test.setTimeout(180_000);
    const panel = await openAndRun(page);

    await panel.getByRole("button", { name: "Remove trial 2" }).first().click();
    await expectRunViews(page, panel, true);
    if (SHOTS) await panel.screenshot({ path: path.join(SHOTS, "02-trial-removed-run-panel.png") });

    await panel.getByRole("button", { name: "Undo", exact: true }).click();
    await expectRunViews(page, panel, false);

    // Adding one is a change to the trial set too.
    await panel.getByRole("button", { name: "+ Add trial" }).click();
    await expectRunViews(page, panel, true);
  });

  test("Run again from the note brings every view up to date", async ({ page }) => {
    test.setTimeout(180_000);
    const panel = await openAndRun(page);
    // (Not "+ Add trial": its all-zero trial never reaches this model's
    // threshold, so the run would not end.)
    await panel.getByRole("button", { name: "Remove trial 2" }).first().click();
    await expectRunViews(page, panel, true);
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith("/api/model/run") && r.ok(), { timeout: 60_000 }),
      panel.getByTestId("stale-results-warning").getByRole("button", { name: "Run again" }).click(),
    ]);
    await page.getByTestId("run-step-through").click();
    await page.getByTestId("trace-next-step").click();
    await expectRunViews(page, panel, false);
  });

  test("changing the execution mode marks the run out of date; changing it back makes it current", async ({ page }) => {
    test.setTimeout(180_000);
    const panel = await openAndRun(page);
    const mode = panel.getByTestId("run-backend").locator("select");
    const options = await mode.locator("option:not([disabled])").evaluateAll((os) =>
      os.map((o) => (o as HTMLOptionElement).value),
    );
    const was = await mode.inputValue();
    const other = options.find((v) => v !== was);
    test.skip(!other, "only one execution mode can run here");
    await mode.selectOption(other!);
    await expectRunViews(page, panel, true, "runSettings");
    await expect(panel.getByTestId("stale-results-warning")).toContainText(
      "Out of date: the run settings changed since this run.",
    );
    await mode.selectOption(was);
    await expectRunViews(page, panel, false);
  });
});
