/**
 * What is wrong with a schedule, why, and how to fix it (#799): a model for
 * each reason. The Run tab or the Inspector has the message; each fix it
 * offers is pressed, the model then runs to its end and the node runs in it,
 * and one Undo puts it back. WHY799_SHOTS=<dir> keeps a picture of each.
 */
import type { Page } from "@playwright/test";
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { mutatingTest as test, expect, fitGraph } from "./test-base";
import { openModel } from "./showGraphViews";

const SHOTS = process.env.WHY799_SHOTS;
if (SHOTS) test.use({ viewport: { width: 1280, height: 1400 }, deviceScaleFactor: 2 });
const ALL = "A trial ends only when every node has run";
const stop = (rule: string) => `comp.scheduler.termination_conds = {pnl.TimeScale.TRIAL: ${rule}}\n`;
const on = (node: string, condition: string) => `comp.scheduler.add_condition(${node}, ${condition})\n`;

interface Reason {
  code: string;
  head: string;
  why: string;
  /** Each fix by its words, and the nodes that must then run. */
  fixes: Record<string, string[]>;
  /** A node to select, where the message isn't about the whole model. */
  node?: string;
}
const CHANGE = "Change when a trial ends…";
const REASONS: Record<string, Reason> = {
  "two passes at once": {
    code: on("B", "pnl.All(pnl.AtPass(1), pnl.AtPass(3))"),
    head: "This model can never finish.", why: `${ALL}.B has to run on pass 1 and on pass 3 of each trial at once, and no pass is both.`,
    fixes: { "Change “all” to “any”": ["A", "B", "C"], "Remove “on pass 1 of each trial”": ["B"], "Remove “on pass 3 of each trial”": ["B"], [CHANGE]: ["A"] },
  },
  "from a later trial": {
    code: on("B", "pnl.AfterNTrials(1)"),
    head: "This model can never finish.", why: `${ALL}.B waits for the first trial to end, and the first trial waits for B.`,
    fixes: { "Remove the condition": ["A", "B", "C"], [CHANGE]: ["A"] },
  },
  "two that wait for each other": {
    code: on("A", "pnl.AfterNCalls(B, 1)"),
    head: "This model can never finish.", why: `${ALL}.A waits for B, and B waits for A, so neither can start.`,
    fixes: { "Remove the condition on A": ["A", "B", "C"], [CHANGE]: [] },
  },
  "never": {
    code: on("C", "pnl.Never()"),
    head: "This model can never finish.", why: `${ALL}.C is set never to run.`,
    fixes: { "Remove the condition": ["A", "B", "C"], [CHANGE]: ["A"] },
  },
  "only in the first trial": {
    code: on("C", "pnl.AtTrial(0)"),
    head: "This run can't get past trial 1.", why: "C runs only in the first trial, and the second waits for it.",
    fixes: { "Keep only the first trial": ["A", "B", "C"], "Remove the condition": ["A", "B", "C"] },
  },
  "a rule set to Never": {
    code: stop("pnl.Never()"),
    head: "This model can never finish.", why: "The rule for when a trial ends is set to Never, so no trial ever ends.",
    fixes: { "Use the default rule": ["A", "B", "C"], [CHANGE]: ["A"] },
  },
  "a rule on two passes at once": {
    code: stop("pnl.All(pnl.AtPass(1), pnl.AtPass(3))"),
    head: "This model can never finish.", why: "A trial has to end on pass 1 and on pass 3 of each trial at once, and no pass is both.",
    fixes: { "Use the default rule": ["A", "B", "C"], [CHANGE]: ["A"] },
  },
  "waits for one that never runs": {
    code: on("B", "pnl.All(pnl.AtPass(1), pnl.AtPass(3))") + stop("pnl.AfterPass(4)"), node: "C",
    head: "C never runs.", why: "It waits for B, and B never runs because it has to run on pass 1 and on pass 3 of each trial at once, and no pass is both.",
    fixes: { "Show B": [] },
  },
  "never, but the model finishes": {
    code: on("B", "pnl.All(pnl.AtPass(1), pnl.AtPass(3))") + stop("pnl.AfterPass(4)"), node: "B",
    head: "B never runs.", why: "It has to run on pass 1 and on pass 3 of each trial at once, and no pass is both.",
    fixes: { "Change “all” to “any”": ["B", "C"], "Remove “on pass 1 of each trial”": ["B", "C"], "Remove “on pass 3 of each trial”": ["B", "C"] },
  },
};

const source = (code: string) => `import psyneulink as pnl

A = pnl.TransferMechanism(name='A')
B = pnl.TransferMechanism(name='B')
C = pnl.TransferMechanism(name='C')
comp = pnl.Composition(name='comp')
comp.add_linear_processing_pathway([A, B, C])
${code}`;

const tab = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).first().click();

for (const [name, reason] of Object.entries(REASONS)) {
  test(`says why, and each fix works: ${name} @ci`, async ({ page }) => {
    test.setTimeout(240_000);
    const file = path.join(mkdtempSync(path.join(tmpdir(), "why799-")), "model.py");
    const code = source(reason.code);
    writeFileSync(file, code);
    await page.goto("/");
    await openModel(page, file);
    await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 2000 }).catch(() => {});
    await fitGraph(page);
    const message = page.getByTestId(reason.node ? "condition-never" : "never-finishes").filter({ visible: true }).last();
    /** To where the message is: the node's Inspector section, or the Run tab, with two trials. */
    const look = async () => {
      if (reason.node) {
        await page.locator(`.react-flow__node[data-id="${reason.node}"]`).click();
        return tab(page, "Inspector");
      }
      await tab(page, "Run");
      await expect(page.getByRole("button", { name: "Run Model" })).toBeVisible();
    };
    const onDisk = () => readFileSync(file, "utf8");
    await look();
    await expect(message.getByTestId("trouble-head")).toHaveText(reason.head);
    await expect(message).toContainText(reason.why);
    const offered = await message.getByRole("button").allTextContents();
    expect(offered.sort()).toEqual(Object.keys(reason.fixes).sort());
    if (SHOTS) await message.screenshot({ path: path.join(SHOTS, `${Object.keys(REASONS).indexOf(name) + 1}.png`) });

    for (const [fix, nodes] of Object.entries(reason.fixes)) {
      await test.step(fix, async () => {
        await look();
        const before = onDisk();
        await message.getByRole("button", { name: fix }).click();
        if (fix.startsWith("Show")) {
          await expect(page.getByTestId("node-schedule").getByTestId("trouble-head")).toHaveText(`${fix.slice(5)} never runs.`);
          return;
        }
        if (fix === CHANGE) {
          const form = page.getByTestId("schedule-overview").filter({ visible: true }).getByTestId("condition-form");
          await form.getByTestId("condition-type").first().selectOption("AfterNPasses");
          await form.getByTestId("condition-form-save").click();
        }
        const trials = fix.startsWith("Keep");
        if (!trials) await expect.poll(onDisk, { timeout: 30_000 }).not.toBe(before);
        await expect(page.getByTestId("never-finishes")).toHaveCount(0);
        await expect(page.getByTestId("condition-never")).toHaveCount(0);

        await tab(page, "Run");
        const [answer] = await Promise.all([
          page.waitForResponse((r) => r.url().endsWith("/api/model/run"), { timeout: 60_000 }),
          page.getByRole("button", { name: "Run Model" }).click(),
        ]);
        expect(answer.status()).toBe(200);
        const ran = new Set(((await answer.json()).executionTrace as string[][]).flat());
        for (const n of nodes) expect([...ran], `${n} runs`).toContain(n);

        // One Undo, and it is as it was.
        if (trials) await page.getByRole("status").filter({ hasText: /^Trials? .*removed/ }).getByRole("button", { name: "Undo" }).click();
        else {
          // Where the graph re-fitted itself after the fix, Undo takes that back first (#533).
          await page.getByTestId("undo-button").click();
          if (/re-fit/.test((await page.getByTestId("redo-button").getAttribute("aria-label")) ?? "")) await page.getByTestId("undo-button").click();
          await expect(page.getByTestId("undo-button")).toBeDisabled();
        }
        await look();
        await expect(message.getByTestId("trouble-head")).toHaveText(reason.head);
      });
    }
  });
}
