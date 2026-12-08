/**
 * Back, and the done steps' dots (#568).
 *
 * A learner who moved on too fast goes back a step, and the step's model is
 * as it was when the step began: back from "which output" to "edit a weight"
 * in Vectors and Matrices puts the matrix back to [[1, 4], …], and the step
 * waits to be done again. A done step's dot goes back there too.
 */
import type { Page } from "@playwright/test";
import { mutatingTest as test, expect } from "../test-base";
import { loadWalkthrough, runWalkthrough } from "../tourDriver";

test.use({ viewport: { width: 1600, height: 1000 } });

const vectors = loadWalkthrough("vectors");
const edit = vectors.steps.findIndex((s) => s.id === "edit-a-weight");

const source = (page: Page) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  page.evaluate(() => (window as any).__pnvTourTest.state().savedSource as string);

const compact = (code: string) => code.replace(/\s+/g, "");

test("Back returns to the previous step with its model as it began", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/?tour=vectors");
  const bar = page.getByTestId("tour-bar");
  await expect(page.getByTestId("tour-back")).toBeDisabled({ timeout: 30_000 });

  // Through "edit a weight", as a learner does it: on to the step after.
  await runWalkthrough(page, { ...vectors, steps: vectors.steps.slice(0, edit + 1) });
  await expect(bar).toHaveAttribute("data-step", String(edit + 2), { timeout: 15_000 });
  await expect.poll(async () => compact(await source(page))).toContain("[[10,4],[2,5],[3,6]]");

  // Back: the weight is 1 again, and the step waits to be done.
  await page.getByTestId("tour-back").click();
  await expect(bar).toHaveAttribute("data-step", String(edit + 1));
  await expect.poll(async () => compact(await source(page)), { timeout: 30_000 }).toContain("[[1,4],[2,5],[3,6]]");
  await page.waitForTimeout(1_500);
  await expect(bar).toHaveAttribute("data-step", String(edit + 1));
  await expect(bar).toHaveAttribute("data-done", "false");

  // A done step's dot goes back there; a step not yet reached has no dot to click.
  await expect(page.getByTestId(`tour-dot-${edit + 2}`)).toHaveCount(0);
  await page.getByTestId("tour-dot-2").click();
  await expect(bar).toHaveAttribute("data-step", "2");
  await expect(page.getByTestId("tour-instruction")).toHaveText(vectors.steps[1].instruct);
});
