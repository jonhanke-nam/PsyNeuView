/**
 * A projection's matrix has one box in the Inspector (#570).
 *
 * The Vectors and Matrices walkthrough's step 8 has the learner change one
 * weight. The Inspector used to show `matrix` twice, under the function and
 * under Projection Parameters; editing the function's box failed ("Could not
 * find parameter 'matrix' in function context"), and a learner who tried it
 * first was left on a step that didn't complete. Now there is one box, and a
 * half-typed value followed by the right one still completes the step.
 */
import { mutatingTest as test, expect } from "./test-base";
import { loadWalkthrough, runWalkthrough } from "./tourDriver";

test.use({ viewport: { width: 1600, height: 1000 } });

const vectors = loadWalkthrough("vectors");
const edit = vectors.steps.findIndex((s) => s.id === "edit-a-weight");

test("matrix_A shows one matrix box, and editing it completes the step", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/?tour=vectors");
  const bar = page.getByTestId("tour-bar");
  // The steps before it, as a learner does them.
  await runWalkthrough(page, { ...vectors, steps: vectors.steps.slice(0, edit) });
  await expect(bar).toHaveAttribute("data-step", String(edit + 1), { timeout: 15_000 });

  await page.getByTestId("rf__edge-matrix_A").click({ force: true });
  await page.getByTestId("tab-inspector").click();
  const boxes = page.getByTestId("param-matrix");
  await expect(boxes).toHaveCount(1, { timeout: 10_000 });
  await expect(page.getByTestId("projection-params").getByTestId("param-matrix")).toHaveCount(1);

  // Enter on a half-typed matrix, then the whole one: the step still completes.
  const box = boxes.first();
  await box.click();
  await box.fill("[[10,4],[2,5],[3,6]");
  await box.press("Enter");
  await box.click();
  await box.fill("[[10,4],[2,5],[3,6]]");
  await box.press("Enter");
  await expect
    .poll(async () => {
      const step = await bar.getAttribute("data-step");
      const words = (await page.getByTestId("tour-instruction").textContent()) ?? "";
      const done = await bar.getAttribute("data-done");
      return Number(step) > edit + 1 || words.trim() === "✓ Done." || done === "true";
    }, { timeout: 20_000, message: "step 8 should complete once the matrix is [[10,4],[2,5],[3,6]]" })
    .toBe(true);
});
