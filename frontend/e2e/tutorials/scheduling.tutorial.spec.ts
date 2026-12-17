/**
 * Scheduling: when each node runs (#770).
 *
 * Driven from `src/walkthroughs/scheduling.yaml`, the file the app reads, so
 * the walkthrough can't drift from the app. It opens Scheduling Basics, reads
 * the evidence node's condition, runs it, adds a condition to the response
 * with the form, sets the evidence to Never in the code, and takes the red
 * sign's fix. This checks what the steps say on the page: the sentence the
 * Inspector reads, the condition written into the code, the sign's words, and
 * that the second run runs.
 */
// mutatingTest: the walkthrough edits the demo, so it needs a clean slate.
import { mutatingTest as test, expect } from "../test-base";
import { docsShot } from "../docsShots";
import { loadWalkthrough, runWalkthrough } from "../tourDriver";

const shot = docsShot("tutorials/assets/tour");

const lesson = loadWalkthrough("scheduling");

test.use({ viewport: { width: 1600, height: 1000 } });

test.describe(`Walkthrough: ${lesson.title}`, () => {
  test("reads, adds and fixes a condition, and the model runs", async ({ page }) => {
    let runs = 0;
    page.on("response", (r) => {
      if (r.url().includes("/api/model/run") && r.request().method() === "POST" && r.ok()) runs += 1;
    });
    await page.goto("/?tour=scheduling");
    const editor = page.locator(".cm-content").first();
    // Each check runs as the next step shows: what the step before did.
    await runWalkthrough(page, lesson, async (step, index) => {
      await page.waitForTimeout(300);
      await page.screenshot({ path: shot(`scheduling-step-${index + 1}.png`) });
      if (step.id === "run-it") {
        await expect(page.getByTestId("node-condition")).toContainText(/each time stimulus has run/i);
      }
      if (step.id === "save-it") {
        await expect(page.getByTestId("condition-type")).toHaveValue("AfterNCalls");
      }
      if (step.id === "back-to-evidence") {
        await expect(editor).toContainText("comp.scheduler.add_condition(response, pnl.AfterNCalls(evidence, 1))");
      }
      if (step.id === "fix-it") {
        await expect(page.getByTestId("condition-never")).toHaveAttribute("data-level", "error");
        await expect(page.getByTestId("condition-never").getByTestId("trouble-head")).toContainText("evidence is set never to run.");
        await expect(page.getByTestId("condition-never")).toContainText(/can never finish/);
      }
      if (step.id === "run-again") {
        await expect(editor).not.toContainText("pnl.Never()");
      }
    });
    await expect(page.getByTestId("tour-bar")).toHaveCount(0, { timeout: 10000 });
    expect(runs, "both runs ran").toBe(2);
  });
});
