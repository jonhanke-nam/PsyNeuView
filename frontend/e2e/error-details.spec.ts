/**
 * A model error's full traceback, under "Show details", and in the
 * diagnostics report (#633).
 *
 * The report: only the last line of an error was ever shown, so a reader
 * couldn't tell whether PsyNeuView or PsyNeuLink had failed. The message stays
 * short; Show details reveals every frame, each marked by whose code it is,
 * with Copy; and `window.__pnvDiagnostics()` carries the same traceback.
 */
import { readOnlyTest as test, expect, closePalette } from "./test-base";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";

// Fails inside PsyNeuLink, at line 5 of the model.
const BAD = `import psyneulink as pnl

a = pnl.TransferMechanism(name='a', input_shapes=2)
b = pnl.TransferMechanism(name='b', input_shapes=3)
p = pnl.MappingProjection(sender=a, receiver=b, matrix=[[1, 2], [3, 4]])
comp = pnl.Composition(name='comp', pathways=[a, p, b])
`;

test.describe("model error details (#633)", { tag: "@ci" }, () => {
  test("Show details reveals the traceback, marked PsyNeuLink and your model, and the report has it", async ({ page, context }) => {
    test.setTimeout(120_000);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const file = path.join(mkdtempSync(path.join(tmpdir(), "errdetails633-")), "bad_projection.py");
    writeFileSync(file, BAD);
    await page.goto("/");
    await closePalette(page);
    await page.getByTestId("open-menu").click();
    await page.getByTestId("open-menu-open-from-path").click();
    const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
    await prompt.fill(file);
    await prompt.press("Enter");
    await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});

    await expect(page.getByText("Model Error", { exact: true })).toBeVisible({ timeout: 90_000 });
    const traceback = page.getByTestId("error-traceback");
    await expect(traceback).toHaveCount(0); // short until asked
    await page.getByTestId("error-details-toggle").first().click();
    await expect(traceback.first()).toBeVisible();
    await expect(traceback.first().locator('[data-owner="psyneulink"]').first()).toContainText("psyneulink/");
    await expect(traceback.first().locator('[data-owner="model"]').first()).toContainText("bad_projection.py:5");
    await expect(page.getByText("Raised inside PsyNeuLink.").first()).toBeVisible();

    await page.getByTestId("error-details-copy").first().click();
    await expect(page.getByTestId("error-details-copy").first()).toHaveText("Copied");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain('[PsyNeuLink] File "psyneulink/');
    expect(copied).toMatch(/^PsyNeuView \S+ · PsyNeuLink \S+/);

    const report = await page.evaluate(() => window.__pnvDiagnostics!());
    const errors = (report.recentErrors as { errors: { type: string; where: { line: number } | null; text: string }[] }).errors;
    expect(errors[0].where?.line).toBe(5);
    expect(errors[0].text).toContain("[Your model]");
  });
});
