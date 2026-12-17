/**
 * Convert to Standard Format never changes a model, and says what it can't
 * keep (#806). It used to drop the weights and conditions and report success.
 */
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import type { Page } from "@playwright/test";
import { mutatingTest as test, expect } from "./test-base";

const PLAIN = `import psyneulink as pnl

a = pnl.TransferMechanism(name='a', input_shapes=[2], function=pnl.Linear())
b = pnl.TransferMechanism(name='b', input_shapes=[2], function=pnl.Linear())
p = pnl.MappingProjection(name='p', sender=a, receiver=b)
comp = pnl.Composition(name='comp')
comp.add_node(a)
comp.add_node(b)
comp.add_projection(p)
`;
const WITH_WEIGHTS = PLAIN.replace("receiver=b)", "receiver=b, matrix=[[1, 2], [3, 4]])") + "comp.scheduler.add_condition(b, pnl.EveryNCalls(a, 3))\n";

async function openAndAsk(page: Page, source: string, typed = ""): Promise<string> {
  const model = path.join(mkdtempSync(path.join(tmpdir(), "convert806-")), "model.py");
  writeFileSync(model, source);
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  if (typed) {
    await page.locator(".cm-content").first().click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(typed);
  }
  await page.locator(".diagnostics-collapsed-bar").click();
  await page.getByRole("button", { name: "Convert to Standard Format" }).click();
  return model;
}

test.describe("Convert to Standard Format keeps the model (#806)", { tag: "@ci" }, () => {
  test("a model it would change is left as it is, and the dialog says what would be lost", async ({ page }) => {
    test.setTimeout(180_000);
    const model = await openAndAsk(page, WITH_WEIGHTS);
    const dialog = page.getByTestId("convert-confirm-dialog");
    await expect(dialog).toContainText("your comments, your own functions");
    await dialog.getByRole("button", { name: "Convert" }).click();
    await expect(dialog).toContainText("Not converted", { timeout: 60_000 });
    await expect(dialog).toContainText("the weights of a → b");
    await expect(dialog).toContainText("the scheduling conditions of b");
    await dialog.getByRole("button", { name: "Close", exact: true }).last().click();
    await expect(dialog).toHaveCount(0);
    expect(readFileSync(model, "utf8")).toBe(WITH_WEIGHTS);
    expect(readdirSync(path.dirname(model)).filter((f) => f.endsWith(".original.py"))).toEqual([]);
  });

  test("a model it keeps is converted, and the message says what was compared", async ({ page }) => {
    test.setTimeout(180_000);
    const model = await openAndAsk(page, PLAIN);
    await page.getByTestId("convert-confirm-dialog").getByRole("button", { name: "Convert" }).click();
    await expect(page.getByTestId("notification").filter({ hasText: "are the same" })).toBeVisible({ timeout: 60_000 });
    expect(readFileSync(model, "utf8")).toContain("# PsyNeuLink Model File");
    expect(readFileSync(model.replace(".py", ".original.py"), "utf8")).toBe(PLAIN);
  });

  test("code typed and not saved is saved first, and is in the original that is kept", async ({ page }) => {
    test.setTimeout(180_000);
    const model = await openAndAsk(page, PLAIN, "# typed");
    const dialog = page.getByTestId("convert-confirm-dialog");
    await expect(dialog).toContainText("changes that aren't saved yet are saved first");
    await dialog.getByRole("button", { name: "Convert" }).click();
    await expect(page.getByTestId("notification").filter({ hasText: "are the same" })).toBeVisible({ timeout: 60_000 });
    expect(readFileSync(model.replace(".py", ".original.py"), "utf8")).toBe(`${PLAIN}# typed`);
  });

  test("converting from the model card closes the card, which would cover the message", async ({ page }) => {
    test.setTimeout(180_000);
    await openAndAsk(page, PLAIN);
    await page.keyboard.press("Escape");
    await page.getByTestId("model-title").click();
    await page.getByTestId("model-card-convert").click();
    await page.getByTestId("convert-confirm-dialog").getByRole("button", { name: "Convert" }).click();
    await expect(page.getByTestId("notification").filter({ hasText: "are the same" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("model-card-convert")).toHaveCount(0);
    await expect(page.getByTestId("model-card-edit")).toHaveCount(0);
  });
});
