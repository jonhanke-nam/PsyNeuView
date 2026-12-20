/**
 * A trial that waits for a value (#799): the yellow note before a run, with
 * Add a limit, and the limit on passes that stops a run whose value is never
 * reached. A stopped run says so wherever it is shown, what it recorded can be
 * stepped through, and the one setting raises the limit or turns it off.
 */
import type { Page } from "@playwright/test";
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { mutatingTest as test, expect, canvasNode, fitGraph, openExecution } from "./test-base";
import { openModel } from "./showGraphViews";

// DECISION adds up its input, so the page's inputs of 1 only take it further from -5.
const WAITS = `import psyneulink as pnl

stim = pnl.TransferMechanism(name='STIM')
decision = pnl.IntegratorMechanism(name='DECISION', function=pnl.SimpleIntegrator)
response = pnl.TransferMechanism(name='RESPONSE')
comp = pnl.Composition(name='comp', pathways=[[stim, decision, response]])
comp.scheduler.add_condition(response, pnl.Threshold(decision, 'value', -5, '<='))
`;

async function open(page: Page, source = WAITS) {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "pass799-")), "model.py");
  writeFileSync(file, source);
  await page.goto("/");
  await openModel(page, file);
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 2000 }).catch(() => {});
  await fitGraph(page);
  return file;
}
const tab = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).first().click();
const yellow = (page: Page) => page.locator('[data-testid="schedule-mark"][data-kind="warning"]');
const setLimit = (page: Page, passes: number) => page.request.post("/api/settings/pass-limit", { data: { passes } });

test("a trial that waits for a value says so in yellow, and Add a limit writes one @ci", async ({ page }) => {
  const file = await open(page);
  const words = /This trial has no limit\. It ends only .*DECISION/;
  await expect(yellow(page)).toHaveCount(1);
  await expect(yellow(page)).toHaveAccessibleName(words);
  await openExecution(page);
  await expect(page.getByTestId("run-sign")).toHaveText("No limit on a trial");
  // It is a note, not a refusal.
  await expect(page.getByTestId("execution-run")).toBeEnabled();

  await yellow(page).click();
  const note = page.getByTestId("node-schedule").getByTestId("condition-never");
  await expect(note).toContainText("This trial has no limit.");
  await note.getByTestId("schedule-fix-limit").click();
  // Nothing is written until Save.
  const form = page.getByTestId("schedule-overview").filter({ visible: true }).getByTestId("condition-form");
  await expect(form).toBeVisible();
  expect(readFileSync(file, "utf8")).toBe(WAITS);
  await form.getByTestId("condition-form-save").click();
  await expect.poll(() => readFileSync(file, "utf8"), { timeout: 30_000 }).toMatch(/TRIAL: pnl\.Any\(pnl\.AllHaveRun\(\), pnl\.AfterNPasses\((n=)?1000\)\)/);
  await expect(page.getByTestId("schedule-no-limit")).toHaveCount(0);
  await expect(yellow(page)).toHaveCount(0);
  await page.getByTestId("undo-button").click();
  await expect(yellow(page)).toHaveCount(1);
});

test("a trial that never ends is stopped, says so everywhere, and can be stepped through @ci", async ({ page }) => {
  try {
    await open(page);
    expect((await setLimit(page, 20)).ok()).toBe(true);
    await openExecution(page);
    await page.getByTestId("execution-run").click();
    const said = /Stopped at 20 passes in trial 1, waiting for RESPONSE to run\./;
    const note = page.getByTestId("run-stopped-at-limit");
    await expect(note).toContainText(said, { timeout: 60_000 });
    await expect(note).toContainText("No trial finished.");
    // Why, and both limits that could be changed.
    await expect(note.getByTestId("trouble-cause")).toContainText(/^The trial ends only .*DECISION/);
    await expect(note.getByRole("button")).toHaveText(["Add a limit…", "Change the limit in Settings…"]);
    await expect(page.getByText(/^Results \(stopped: 0 of \d+ trials finished\)/)).toBeVisible();
    // A run shows its finished results; Step through brings in the trace bar (#611).
    await page.getByTestId("run-step-through").click();
    await expect(page.getByTestId("trace-stopped")).toContainText("Stopped in trial 1");
    await expect(page.getByTestId("trace-stopped")).toContainText(said);

    // Every pass it made is there to step through: STIM and DECISION, 20 times.
    const bar = page.getByTestId("trace-bar");
    await expect(bar).toContainText(/of 40/);
    await page.getByTestId("trace-next-step").click();
    await expect(bar).toContainText(/Timestep 2 of 40/);
    await openExecution(page, "run-state");
    await expect(page.getByTestId("run-state-stopped")).toContainText(said);
    await canvasNode(page, "DECISION").first().click();
    await tab(page, "Inspector");
    await expect(page.getByTestId("trajectory-stopped")).toContainText(said);
  } finally {
    await setLimit(page, 1000);
  }
});

test("the limit can be raised or turned off in Settings @ci", async ({ page }) => {
  try {
    await open(page);
    expect((await setLimit(page, 20)).ok()).toBe(true);
    await openExecution(page);
    await page.getByTestId("execution-run").click();
    await page.getByTestId("run-stopped-at-limit-limit").click({ timeout: 60_000 });
    const passes = page.getByTestId("setting-pass-limit");
    await expect(passes).toHaveValue("20");
    const now = async () => (await (await page.request.get("/api/settings/pass-limit")).json()).passes;
    await passes.fill("1000");
    await passes.press("Enter");
    await expect.poll(now).toBe(1000);
    await page.getByTestId("pass-limit-on").click();
    await expect.poll(now).toBe(0);
    await expect(page.getByTestId("pass-limit-on")).not.toBeChecked();
    await page.getByTestId("pass-limit-on").click();
    await expect.poll(now).toBe(1000);
    await page.keyboard.press("Escape");
    await page.getByTestId("execution-run").click();
    await expect(page.getByTestId("run-stopped-at-limit")).toContainText("Stopped at 1,000 passes", { timeout: 60_000 });
    // A run shows its finished results; Step through brings in the trace, and
    // with it the "n/1000" counts (#611).
    await page.getByTestId("run-step-through").click();
    // A count this long stands clear of the node's name.
    for (const name of ["STIM", "DECISION"]) {
      const badge = page.getByTestId(`run-badge-${name}`);
      await expect(badge).toContainText("/1000");
      const gap = await badge.evaluate((el, label) => {
        const walk = document.createTreeWalker(el.closest(".react-flow__node")!, NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) {
          if (walk.currentNode.textContent !== label) continue;
          const r = document.createRange();
          r.selectNodeContents(walk.currentNode);
          const [a, b] = [r.getBoundingClientRect(), el.getBoundingClientRect()];
          return Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom);
        }
        return null;
      }, name);
      expect(gap, name).not.toBeNull();
      expect(gap!, name).toBeGreaterThan(-4); // the text's box is taller than its letters
    }
  } finally {
    await setLimit(page, 1000);
  }
});
