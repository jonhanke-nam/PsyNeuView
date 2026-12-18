/**
 * A model that is certain never to finish (#799): said in red before and
 * after the condition is added, in the Inspector, beside Run and Start
 * Learning, and at the node; not run, learned or stepped, whatever asks for
 * it; and run again once it is changed. A node that never runs in a model
 * that finishes is yellow, and stops nothing. Editing and saving always work.
 */
import type { Page } from "@playwright/test";
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { mutatingTest as test, expect, canvasNode, fitGraph, openExecution } from "./test-base";
import { openModel } from "./showGraphViews";

const model = (more = "") => `import psyneulink as pnl

A = pnl.TransferMechanism(name='A')
B = pnl.TransferMechanism(name='B')
C = pnl.TransferMechanism(name='C')
comp = pnl.Composition(name='comp')
comp.add_linear_processing_pathway([A, B, C])
${more}`;
const LEARNS = `import psyneulink as pnl

A = pnl.TransferMechanism(name='A')
B = pnl.TransferMechanism(name='B')
comp = pnl.Composition(name='comp')
comp.add_backpropagation_learning_pathway([A, B])
comp.scheduler.add_condition(B, pnl.Never())
`;

async function open(page: Page, source: string) {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "never799-")), "model.py");
  writeFileSync(file, source);
  await page.goto("/");
  await openModel(page, file);
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 2000 }).catch(() => {});
  await fitGraph(page);
  return file;
}
const runButton = (page: Page) => page.getByTestId("execution-run");
const box = (page: Page) => page.getByTestId("never-finishes").filter({ visible: true }); // the Inspector keeps its own
const mark = (page: Page, kind: string) => page.locator(`[data-testid="schedule-mark"][data-kind="${kind}"]`);
const onDisk = (file: string) => expect.poll(() => readFileSync(file, "utf8"), { timeout: 30_000 });

/** Fails the test if the page asks the server to run anything. */
function noRuns(page: Page): string[] {
  const asked: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && /\/api\/(model\/(run|learn)|jobs)$/.test(new URL(r.url()).pathname)) asked.push(r.url());
  });
  return asked;
}

test("Run says why in red, shows the cause, and runs once it is removed @ci", async ({ page }) => {
  const asked = noRuns(page);
  const file = await open(page, model("comp.scheduler.add_condition(B, pnl.Never())\n"));
  await expect(mark(page, "error")).toHaveAccessibleName(/B is set never to run\. A trial ends only when every node has run, so this model can never finish/);
  await openExecution(page);
  await expect(page.getByTestId("run-sign")).toHaveText("Can never finish");
  await expect(runButton(page)).toBeDisabled();
  await expect(box(page)).toContainText("This model can never finish");
  await expect(box(page)).toContainText("B is set never to run.");

  await mark(page, "error").click();
  await expect(page.getByTestId("node-schedule").getByTestId("condition-never")).toContainText("B is set never to run.");
  await expect(page.getByTestId("node-schedule").getByTestId("schedule-title-sign")).toHaveAttribute("data-kind", "error");

  await openExecution(page);
  expect(asked).toEqual([]);
  await box(page).getByTestId("schedule-fix-remove").click();
  await onDisk(file).not.toContain("Never");
  await expect(box(page)).toHaveCount(0);
  await expect(mark(page, "error")).toHaveCount(0);
  await runButton(page).click();
  await expect(page.getByText(/^Results \(/)).toBeVisible({ timeout: 60_000 });
});

test("more trials than it can get through is refused; as many as it can, run @ci", async ({ page }) => {
  await open(page, model("comp.scheduler.add_condition(C, pnl.AtTrial(0))\n"));
  await expect(mark(page, "condition")).toHaveCount(1); // the model itself can finish
  await openExecution(page);
  const remove = page.getByRole("button", { name: /^(Remove|Delete) trial/ });
  if ((await remove.count()) < 2) await page.getByRole("button", { name: /Add trial/ }).click();
  await expect(box(page)).toContainText("This run can't get past trial 1.");
  await expect(box(page)).toContainText("can be run with one");
  await expect(runButton(page)).toBeDisabled();
  for (let i = 0; i < 10 && (await box(page).count()) > 0; i++) await remove.last().click();
  await runButton(page).click();
  await expect(page.getByText("Results (1 trials)")).toBeVisible({ timeout: 60_000 });
});

test("a rule for when a trial ends that can never be met is said before it is set, and can go back to the default @ci", async ({ page }) => {
  const file = await open(page, model("comp.scheduler.termination_conds = {pnl.TimeScale.TRIAL: pnl.Never()}\n"));
  await openExecution(page);
  await expect(box(page)).toContainText("The rule for when a trial ends is set to Never, so no trial ever ends.");
  await box(page).getByTestId("schedule-fix-default").click();
  await onDisk(file).not.toContain("Never");
  await expect(runButton(page)).toBeEnabled();
});

test("Learn is refused in the same words @ci", async ({ page }) => {
  const asked = noRuns(page);
  await open(page, LEARNS);
  await openExecution(page, "learning");
  await expect(page.getByTestId("learn-sign")).toHaveText("Can never finish");
  await expect(page.getByTestId("execution-learn")).toBeDisabled();
  // #868: one warning box in the tab, in the row of controls, for Run and Learn.
  await expect(box(page)).toHaveCount(1);
  await expect(page.getByTestId("run-sticky-row").getByTestId("never-finishes")).toContainText("This model can never finish");
  expect(asked).toEqual([]);
});

test("a node that never runs in a model that finishes is yellow, and it runs @ci", async ({ page }) => {
  await open(page, model("comp.scheduler.add_condition(C, pnl.All(pnl.AtPass(1), pnl.AtPass(3)))\ncomp.scheduler.termination_conds = {pnl.TimeScale.TRIAL: pnl.AfterPass(4)}\n"));
  await expect(mark(page, "warning")).toHaveAccessibleName(/C never runs\. It has to run on pass 1 and on pass 3/);
  await openExecution(page);
  await expect(page.getByTestId("run-sign")).toHaveText("C never runs");
  await expect(box(page)).toHaveCount(0);
  await runButton(page).click();
  await expect(page.getByText(/^Results \(/)).toBeVisible({ timeout: 60_000 });
});

test("the scheduling demo runs to its end @ci", async ({ page }) => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "never799-")), "scheduling_demo.py");
  copyFileSync("../backend/demos/scheduling_demo.py", file);
  await page.goto("/");
  await openModel(page, file);
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 2000 }).catch(() => {});
  await expect(canvasNode(page, "sensor").first()).toBeVisible();
  await openExecution(page);
  await expect(page.getByTestId("run-sign")).toHaveCount(0); // nothing to attend to
  await runButton(page).click();
  await expect(page.getByText(/^Results \(/)).toBeVisible({ timeout: 60_000 });
});
