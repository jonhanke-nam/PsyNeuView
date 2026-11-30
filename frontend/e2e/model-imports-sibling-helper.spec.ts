/**
 * A model can import a helper file next to it, as with `python model.py` (#494).
 *
 * Writes a model whose mechanism takes its slope from `helpers_494.py` in the
 * same folder, with no `sys.path` line of its own. Before #494 it failed to
 * open with "No module named 'helpers_494'". It must open, and a run must use
 * the helper's slope.
 */
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { mutatingTest as test, expect } from "./test-base";

const MODEL = `import psyneulink as pnl
from helpers_494 import SLOPE

doubler = pnl.TransferMechanism(name='doubler', function=pnl.Linear(slope=SLOPE))
comp = pnl.Composition(name='comp')
comp.add_node(doubler)
`;

test.describe("helper files next to a model (#494)", { tag: "@ci" }, () => {
  test("a model importing a sibling helper opens and runs with it", async ({ page }) => {
    test.setTimeout(120_000);
    const dir = mkdtempSync(path.join(tmpdir(), "sibling494-"));
    writeFileSync(path.join(dir, "helpers_494.py"), "SLOPE = 2.0\n");
    const file = path.join(dir, "uses_helper.py");
    writeFileSync(file, MODEL);

    await page.goto("/");
    await page.getByRole("button", { name: /Open/ }).first().click();
    await page.getByRole("button", { name: "Open from path…" }).click();
    const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
    await prompt.fill(file);
    await prompt.press("Enter");
    await expect(page.getByText("uses_helper.py").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".react-flow__node").filter({ hasText: "doubler" }).first())
      .toBeVisible({ timeout: 30_000 });

    await page.getByTestId("tab-run").click();
    await page.getByTestId("run-trial-input-doubler-1").fill("[3]");
    const runResp = page.waitForResponse((r) => r.url().endsWith("/api/model/run") && r.ok(), {
      timeout: 60_000,
    });
    await page.getByRole("button", { name: /Run Model/ }).click();
    const data = await (await runResp).json();
    expect(data.error ?? null).toBeNull();
    const first = data.results[0];
    const output = (first.output ?? first) as number[][];
    expect(output[0][0]).toBeCloseTo(6.0);
  });
});
