/**
 * The Execution tab calls its backend choice "Execution mode" (#329), one
 * control for Run and Learn (#868).
 *
 * PsyNeuLink calls it `ExecutionMode`, so PsyNeuView does too: the label reads
 * "Execution mode", the options are PsyNeuLink's mode names (Python, PyTorch,
 * LLVM (compiled)) and none of them says "graph". At the Mac app's default
 * 1200px window the longer label must not wrap anything: the Run label stays
 * one line, level with Run, without the panel scrolling sideways, and Learn
 * stays in the same row.
 */
import { readOnlyTest as test, expect, openExecution } from "./test-base";

test.describe("Execution mode label", { tag: "@ci" }, () => {
  test("the Run and Learn panels say Execution mode, and no option says graph", async ({ page }) => {
    test.setTimeout(120_000);
    // The Mac app's default window.
    await page.setViewportSize({ width: 1200, height: 800 });
    await page.goto("/");
    await page.getByTestId("open-menu").click();
    // The catalogs are in File ▸ Open (#712).
    await page.getByTestId("file-menu-open").click();
    await page.getByText("Autodiff Feedforward", { exact: true }).click();
    await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });

    // Run: the label, its options, and the row it sits in.
    await openExecution(page);
    const runMode = page.getByTestId("run-backend");
    await expect(runMode).toBeVisible({ timeout: 30_000 });
    expect(await runMode.evaluate((el) => el.firstChild?.textContent?.trim())).toBe("Execution mode");
    const runOptions = await runMode.locator("option").allTextContents();
    expect(runOptions.map((o) => o.split(" — ")[0])).toEqual(["PyTorch", "Python", "LLVM (compiled)"]);
    for (const option of runOptions) expect(option.toLowerCase()).not.toContain("graph");

    // One line, level with Run, and the row doesn't overflow.
    const runModel = page.getByTestId("execution-run");
    const label = (await runMode.boundingBox())!;
    const button = (await runModel.boundingBox())!;
    expect(Math.abs(label.y - button.y), "the label level with Run").toBeLessThanOrEqual(1);
    expect(label.height, "the label on one line").toBeLessThanOrEqual(button.height + 2);
    const { scrollWidth, clientWidth } = await page.getByTestId("run-panel").evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    expect(scrollWidth, "the Run panel doesn't scroll sideways").toBeLessThanOrEqual(clientWidth + 1);

    // #868: Learn uses the same one control: there is no second one under
    // Learning, and Learn sits in the row beside it.
    await openExecution(page, "learning");
    await expect(page.getByTestId("panel-execution").locator("label:visible", { hasText: /^Execution mode/ })).toHaveCount(1);
    const learn = (await page.getByTestId("execution-learn").boundingBox())!;
    expect(Math.abs(learn.y + learn.height / 2 - (label.y + label.height / 2)), "Learn on the same row").toBeLessThanOrEqual(4);
  });
});
