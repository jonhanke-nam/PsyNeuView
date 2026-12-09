/**
 * Add a port to a mechanism (#656).
 *
 * Right-click a mechanism ▸ Add port ▸ Output port…, name it, and the port is
 * written into the mechanism's `output_ports` in the code, keeping its
 * RESULT port; it shows in the Inspector's port list and, with Show ports on,
 * on the graph. A port PsyNeuLink refuses (a second input on a DDM) is not
 * written, and the dialog says why. One Undo takes the added port out again.
 * The code side of every kind is backend/tests/test_add_port.py.
 */
import { readOnlyTest as test, expect, closePalette, fitGraph, canvasNode } from "./test-base";
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";

type Page = import("@playwright/test").Page;
const SHOTS = process.env.PNV_SHOT_DIR;

const MODEL = `import psyneulink as pnl

stim = pnl.TransferMechanism(name='stim', input_shapes=2)
decision = pnl.DDM(name='decision')
comp = pnl.Composition(name='comp', pathways=[stim, decision])
`;

async function openModel(page: Page): Promise<string> {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "add-port-")), "add_port_model.py");
  writeFileSync(file, MODEL);
  await page.goto("/");
  await page.getByRole("button", { name: /Open/ }).first().click();
  await page.getByRole("button", { name: "Open from path…" }).click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node-mechanismNode")).toHaveCount(2, { timeout: 60_000 });
  await closePalette(page);
  await fitGraph(page);
  return file;
}

/** The code the editor holds (Undo changes the editor's copy, as every Undo does). */
const editorText = (page: Page) => page.evaluate(() => (window as any).__pnvUndoTest.source() as string);
const inspector = (page: Page) => page.getByTestId("tab-inspector").locator("xpath=../..");

test.describe("Add a port to a mechanism (#656)", { tag: "@ci" }, () => {
  test("right-click ▸ Add port ▸ Output port, named: in the code, the Inspector and the graph; a refusal; Undo", async ({ page }) => {
    test.setTimeout(180_000);
    const file = await openModel(page);

    // Show ports, so the new port's dot is drawn.
    await page.getByTestId("graph-view-options-button").click();
    const showPorts = page.getByTestId("toolbar-show-ports");
    if (!(await showPorts.isChecked())) await showPorts.click();
    await page.keyboard.press("Escape");

    // Right-click ▸ Add port ▸ Input port, Output port (no signals on a TransferMechanism).
    const stim = canvasNode(page, "stim").first();
    await stim.click({ button: "right" });
    await expect(page.getByTestId("node-context-menu")).toBeVisible();
    await page.getByTestId("node-menu-add-port").click();
    await expect(page.getByTestId("node-menu-add-port-input")).toHaveText("Input port…");
    await expect(page.getByTestId("node-menu-add-port-control")).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "1-node-menu-add-port.png") });
    await page.getByTestId("node-menu-add-port-output").click();

    const dialog = page.getByTestId("add-port-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Add output port");
    await expect(page.getByTestId("add-port-size")).toHaveCount(0); // a size only for an input port
    await page.getByTestId("add-port-name").fill("copy");
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "2-add-output-port-dialog.png") });
    await page.getByTestId("add-port-confirm").click();
    await expect(dialog).toHaveCount(0, { timeout: 60_000 });

    // In the code, after the port it already had.
    const line = "stim = pnl.TransferMechanism(name='stim', input_shapes=2, output_ports=['RESULT', 'copy'])";
    expect(readFileSync(file, "utf8")).toContain(line);
    await expect.poll(() => editorText(page)).toContain(line);

    // On the graph, with Show ports on.
    await expect(stim.locator('.react-flow__handle[data-handleid="copy"]')).toBeVisible();

    // In the Inspector's port list: the new port can be removed, RESULT (the
    // mechanism's own, not written as such) can't.
    await stim.click();
    await page.getByTestId("tab-inspector").click();
    const panel = inspector(page);
    await expect(panel.getByRole("textbox", { name: "Display name for port copy" })).toBeVisible();
    await expect(panel.locator('button[data-tip="Remove port"]')).toHaveCount(1);
    await expect(panel.getByTestId("inspector-add-port")).toBeVisible();
    await panel.getByTestId("inspector-add-port").scrollIntoViewIfNeeded();
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "3-port-in-inspector-and-graph.png") });

    // A refusal: a DDM takes one input. Nothing is written; the dialog says why.
    const before = readFileSync(file, "utf8");
    await canvasNode(page, "decision").first().click();
    await page.getByTestId("tab-inspector").click();
    await inspector(page).getByTestId("inspector-add-port").click();
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId("add-port-kind-input").locator("input")).toBeChecked();
    await page.getByTestId("add-port-name").fill("second");
    await page.getByTestId("add-port-confirm").click();
    await expect(page.getByTestId("add-port-error")).toContainText("PsyNeuLink couldn't build the model with this change, so it wasn't made", {
      timeout: 60_000,
    });
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "4-refused.png") });
    expect(readFileSync(file, "utf8")).toBe(before);
    await page.getByTestId("add-port-cancel").click();
    await expect(dialog).toHaveCount(0);

    // One Undo takes the port out of the code and off the mechanism.
    await page.getByTestId("undo-button").click();
    await expect.poll(() => editorText(page), { timeout: 30_000 }).not.toContain("'copy'");
    await expect(stim.locator('.react-flow__handle[data-handleid="copy"]')).toHaveCount(0, { timeout: 30_000 });
    await stim.click();
    await page.getByTestId("tab-inspector").click();
    await expect(inspector(page).getByRole("textbox", { name: "Display name for port copy" })).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "5-after-undo.png") });
  });
});
