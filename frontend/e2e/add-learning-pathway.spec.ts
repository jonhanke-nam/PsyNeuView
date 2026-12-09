/**
 * Add learning to this pathway (#657).
 *
 * The XOR network with its learning call taken out has nothing to train.
 * Selecting its three nodes and choosing right-click ▸ Add learning to this
 * pathway… writes PsyNeuLink's own add_backpropagation_learning_pathway call;
 * the Learn tab then trains it and the error at the target falls; one Undo
 * takes the call out again. Not a backend check of every type: that is
 * backend/tests/test_add_learning_pathway.py.
 */
import { readOnlyTest as test, expect, closePalette, fitGraph } from "./test-base";
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

type Page = import("@playwright/test").Page;
const here = path.dirname(fileURLToPath(import.meta.url));
const DEMO = path.resolve(here, "../../backend/demos/xor_learning.py");
const LEARNING_CALL =
  "learning_components = xor_comp.add_backpropagation_learning_pathway(\n" +
  "    pathway=[input, input_weights, hidden, output_weights, output])";
const PLAIN = "xor_comp.add_linear_processing_pathway(pathway=[input, input_weights, hidden, output_weights, output])";

async function openXorWithoutLearning(page: Page): Promise<string> {
  const text = readFileSync(DEMO, "utf8");
  expect(text).toContain(LEARNING_CALL);
  const file = path.join(mkdtempSync(path.join(tmpdir(), "add-learning-")), "xor_learning.py");
  writeFileSync(file, text.replace(LEARNING_CALL, PLAIN));
  await page.goto("/");
  await page.getByRole("button", { name: /Open/ }).first().click();
  await page.getByRole("button", { name: "Open from path…" }).click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node-mechanismNode")).toHaveCount(3, { timeout: 60_000 });
  await closePalette(page);
  await fitGraph(page);
  return file;
}

const mech = (page: Page, label: string) =>
  page.locator(".react-flow__node-mechanismNode").filter({ hasText: new RegExp(`^\\s*${label}`) }).first();

test.describe("Add learning to this pathway (#657)", { tag: "@ci" }, () => {
  test("backpropagation on XOR's pathway: Learn lowers the error, and one Undo removes it", async ({ page }) => {
    test.setTimeout(180_000);
    const file = await openXorWithoutLearning(page);

    // Nothing to train yet; the Learn tab offers to add learning.
    await page.getByText("Learn", { exact: true }).first().click();
    await expect(page.getByTestId("learn-not-learnable")).toBeVisible();
    await expect(page.getByTestId("learn-add-learning")).toBeVisible();

    // Never offered where no learning type fits: one ordinary node, or two
    // nodes with a gap between them.
    await mech(page, "Hidden").click({ button: "right" });
    await expect(page.getByTestId("node-context-menu")).toBeVisible();
    await expect(page.getByTestId("node-menu-add-learning")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await mech(page, "Input").click();
    await mech(page, "Output").click({ modifiers: ["Shift"] });
    await mech(page, "Output").click({ button: "right" });
    await expect(page.getByTestId("node-menu-selection-count")).toBeVisible();
    await expect(page.getByTestId("node-menu-add-learning")).toHaveCount(0);
    await page.keyboard.press("Escape");

    // Select the pathway in any order; the menu is about all of it.
    await mech(page, "Output").click();
    await mech(page, "Input").click({ modifiers: ["Shift"] });
    await mech(page, "Hidden").click({ modifiers: ["Shift"] });
    await mech(page, "Hidden").click({ button: "right" });
    await expect(page.getByTestId("node-menu-add-learning")).toHaveText("Add learning to this pathway…");
    await page.getByTestId("node-menu-add-learning").click();

    const dialog = page.getByTestId("add-learning-dialog");
    await expect(dialog).toBeVisible();
    // In pathway order, read from the arrows.
    await expect(page.getByTestId("add-learning-pathway")).toHaveText("Input → Hidden → Output");
    await expect(page.getByTestId("add-learning-type-backpropagation").locator("input")).toBeChecked();
    // TD and reinforcement take exactly two nodes.
    await expect(page.getByTestId("add-learning-type-td").locator("input")).toBeDisabled();
    await expect(page.getByTestId("add-learning-output")).toHaveValue("2");
    await page.getByTestId("add-learning-rate").fill("3");
    await page.getByTestId("add-learning-confirm").click();
    await expect(dialog).toHaveCount(0, { timeout: 60_000 });

    expect(readFileSync(file, "utf8")).toContain(
      "xor_comp.add_backpropagation_learning_pathway(pathway=[input, input_weights, hidden, output_weights, output], learning_rate=3)",
    );
    // The learning parts are hidden with the Learning view off, and the strip says so.
    await expect(page.getByTestId("hidden-parts-notice")).toContainText(/learning/i);

    // The Learn tab is ready, with the new target for Output.
    await page.getByText("Learn", { exact: true }).first().click();
    await expect(page.getByRole("button", { name: /Start Learning/i })).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("learn-epochs").fill("60");
    const done = page.waitForResponse(
      (r) => /\/api\/jobs\/[^/]+$/.test(r.url()) && r.request().method() === "GET",
      { timeout: 120_000 },
    );
    await page.getByRole("button", { name: /Start Learning/i }).click();
    await expect(page.getByText(/Training complete/i)).toBeVisible({ timeout: 120_000 });
    const losses = (await (await done).json()).result.epochLosses as number[];
    expect(losses.length).toBe(60);
    expect(losses[losses.length - 1]).toBeLessThan(losses[0]);

    // One Undo takes the call out of the code (the editor's copy, as every
    // Undo does; Save or autosave writes it), and with it the learning.
    await page.getByTestId("undo-button").click();
    await expect(page.getByTestId("learn-not-learnable")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("hidden-parts-notice")).toHaveCount(0);
  });
});
