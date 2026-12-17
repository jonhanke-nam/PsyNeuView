/**
 * Convert to Standard Format keeps the model and the person's code (#806): it
 * adds a header and section headings. It used to write the model out again,
 * without its weights, conditions and comments, and report success.
 */
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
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
const WITH_WEIGHTS = "# My notes on this model\n" + PLAIN.replace("receiver=b)", "receiver=b, matrix=[[1, 2], [3, 4]])") + "comp.scheduler.add_condition(b, pnl.EveryNCalls(a, 3))\n";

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
  test("the person's code is kept, headings are added, and a new node lands under its heading", async ({ page }) => {
    test.setTimeout(180_000);
    const model = await openAndAsk(page, WITH_WEIGHTS);
    const dialog = page.getByTestId("convert-confirm-dialog");
    await expect(dialog).toContainText("Your code, comments and functions stay as they are");
    await dialog.getByRole("button", { name: "Convert" }).click();
    await expect(page.getByTestId("notification").filter({ hasText: "are the same" })).toBeVisible({ timeout: 60_000 });
    const converted = readFileSync(model, "utf8");
    expect(converted).toContain("# PsyNeuLink Model File");
    for (const line of WITH_WEIGHTS.split("\n")) expect(converted).toContain(line);
    expect(readFileSync(model.replace(".py", ".original.py"), "utf8")).toBe(WITH_WEIGHTS);

    // The Components panel's edit, on the converted file.
    const added = await page.request.post("/api/model/structural-change", {
      data: { file_path: model, changes: { action: "add_node", var_name: "c", type: "ProcessingMechanism", params: {}, composition: "comp" } },
    });
    expect(added.ok(), await added.text()).toBe(true);
    const text = readFileSync(model, "utf8");
    expect(text.indexOf("# Mechanisms")).toBeLessThan(text.indexOf("c = pnl.ProcessingMechanism("));
    expect(text.indexOf("c = pnl.ProcessingMechanism(")).toBeLessThan(text.indexOf("# Projections"));
  });

  test("when the converted model would differ, the dialog says what would be lost", async ({ page }) => {
    test.setTimeout(180_000);
    // Convert keeps every model we know, so the server's refusal is played here;
    // backend/tests/test_convert_keeps_model.py covers the refusal itself.
    const loses = ["the weights of a → b", "the scheduling conditions of b"];
    await page.route("**/api/model/convert", (route) =>
      route.fulfill({ status: 422, json: { detail: { message: "The converted model wouldn't be the same", loses } } }));
    const model = await openAndAsk(page, PLAIN);
    const dialog = page.getByTestId("convert-confirm-dialog");
    await dialog.getByRole("button", { name: "Convert" }).click();
    await expect(dialog).toContainText("Not converted");
    for (const line of loses) await expect(dialog).toContainText(line);
    await dialog.getByRole("button", { name: "Close", exact: true }).last().click();
    await expect(dialog).toHaveCount(0);
    expect(readFileSync(model, "utf8")).toBe(PLAIN);
  });

  test("code edited while Convert checks is said to be newer than what was checked (#834)", async ({ page }) => {
    test.setTimeout(180_000);
    let answer: () => void = () => {};
    const answered = new Promise<void>((resolve) => { answer = resolve; });
    let asked = 0;
    await page.route("**/api/model/convert", async (route) => {
      asked += 1;
      if (asked === 1) await answered;
      await route.fulfill({ status: 422, json: { detail: { message: "The converted model wouldn't be the same", loses: ["the weights of a → b"] } } });
    });
    await openAndAsk(page, PLAIN);
    const dialog = page.getByTestId("convert-confirm-dialog");
    await dialog.getByRole("button", { name: "Convert" }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => asked).toBe(1);
    // Typed while the two are compared.
    await page.locator(".cm-content").first().click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("# typed meanwhile");
    answer();
    await expect(dialog).toContainText("Not converted");
    await expect(page.getByTestId("convert-loses-is-old")).toContainText("as it was when you chose Convert");
    await dialog.getByRole("button", { name: "Check again" }).click();
    await expect.poll(() => asked).toBe(2);
    // Nothing typed during the second check: the list is about the code as it is.
    await expect(dialog).toContainText("Not converted");
    await expect(page.getByTestId("convert-loses-is-old")).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Check again" })).toHaveCount(0);
  });

  test("a model that reads its own file is converted, and told the check can't confirm it (#834)", async ({ page }) => {
    test.setTimeout(180_000);
    const model = await openAndAsk(page, `${PLAIN}with open(__file__) as f:\n    own = f.read()\n`);
    await page.getByTestId("convert-confirm-dialog").getByRole("button", { name: "Convert" }).click();
    await expect(page.getByTestId("notification").filter({ hasText: "reads its own file" }))
      .toContainText("can't confirm", { timeout: 60_000 });
    expect(readFileSync(model, "utf8")).toContain("# PsyNeuLink Model File");
  });

  test("when it isn't converted, the dialog says so for a model that reads its own file too (#834)", async ({ page }) => {
    test.setTimeout(180_000);
    const note = "This model reads its own file, and both versions were built reading the file as it is now.";
    await page.route("**/api/model/convert", (route) =>
      route.fulfill({ status: 422, json: { detail: { message: "The converted model wouldn't be the same", loses: ["the weights of a → b"], note } } }));
    await openAndAsk(page, PLAIN);
    const dialog = page.getByTestId("convert-confirm-dialog");
    await dialog.getByRole("button", { name: "Convert" }).click();
    await expect(dialog).toContainText("Not converted");
    await expect(page.getByTestId("convert-loses-note")).toHaveText(note);
  });

  test("code typed and not saved is saved first, and is in both files", async ({ page }) => {
    test.setTimeout(180_000);
    const model = await openAndAsk(page, PLAIN, "# typed");
    const dialog = page.getByTestId("convert-confirm-dialog");
    await expect(dialog).toContainText("changes that aren't saved yet are saved first");
    await dialog.getByRole("button", { name: "Convert" }).click();
    await expect(page.getByTestId("notification").filter({ hasText: "are the same" })).toBeVisible({ timeout: 60_000 });
    expect(readFileSync(model.replace(".py", ".original.py"), "utf8")).toBe(`${PLAIN}# typed`);
    expect(readFileSync(model, "utf8")).toContain("# typed");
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
