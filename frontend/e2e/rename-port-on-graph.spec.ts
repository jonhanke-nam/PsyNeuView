/**
 * Rename a port on the graph, by double-clicking its name (#828).
 *
 * In an expanded node's port list, pointing at a port's name says it can be
 * renamed; a double-click opens it in place, and Enter writes the new name to
 * the mechanism's code through the Inspector's route (/api/model/rename-port),
 * as one Undo step. A name the Inspector refuses is refused here too, with the
 * reason, and nothing is written. On a read-only model the name says why it
 * can't be renamed, on hover, and a double-click says so briefly with Save a
 * copy as… (#867), on the graph and in the Inspector.
 * The route is unchanged; its code side is in backend/tests/test_file_writer.py
 * and test_api.py.
 */
import { readOnlyTest as test, expect, closePalette, fitGraph, canvasNode } from "./test-base";
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";

type Page = import("@playwright/test").Page;
const SHOTS = process.env.PNV_SHOT_DIR;

const MODEL = `import psyneulink as pnl

stim = pnl.TransferMechanism(name='stim', input_shapes=2, output_ports=['RESULT', 'copy'])
decision = pnl.DDM(name='decision')
comp = pnl.Composition(name='comp', pathways=[stim, decision])
`;

async function openModel(page: Page, text: string): Promise<string> {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "rename-port-")), "rename_port_model.py");
  writeFileSync(file, text);
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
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

/** Expand a node (its menu's Expand Node), so its port list shows. */
async function expand(page: Page, name: string) {
  await canvasNode(page, name).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Expand Node" }).or(page.getByText("Expand Node", { exact: true })).first().click();
  // The expanded node is taller than the fitted one. Fit again so its port list
  // is on screen: on CI's runner it reached under the Inspector, and the hover
  // landed on the panel (rc4 batch, #841).
  await expect(canvasNode(page, name).first().locator('[data-testid="node-port-name"]').first()).toBeVisible({ timeout: 30_000 });
  await fitGraph(page);
}

const portName = (page: Page, node: string, kind: "input" | "output", name: string) =>
  canvasNode(page, node).first().locator(`[data-testid="node-port-name"][data-port-kind="${kind}"][data-port-name="${name}"]`);

test.describe("Rename a port on the graph (#828)", { tag: "@ci" }, () => {
  test("double-click a port's name: hover says so, Enter writes it, a bad name is refused, one Undo takes it back", async ({ page }) => {
    test.setTimeout(180_000);
    const file = await openModel(page, MODEL);
    await expand(page, "stim");

    // Pointing at the name says it can be renamed.
    const copy = portName(page, "stim", "output", "copy");
    await expect(copy).toBeVisible({ timeout: 30_000 });
    await expect(copy).toHaveAttribute("data-tip", "Double-click to rename this port");
    await copy.hover();
    await expect(copy).toHaveCSS("text-decoration-style", "dotted");
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "1-hover.png") });

    // A double-click opens it in place, and doesn't fold the node.
    await copy.dblclick();
    const field = page.getByTestId("node-port-name-input");
    await expect(field).toBeVisible();
    await expect(field).toHaveValue("copy");
    await expect(portName(page, "stim", "output", "RESULT")).toBeVisible();

    // A name the Inspector refuses: one already used, then one that isn't a name.
    const before = readFileSync(file, "utf8");
    await field.fill("RESULT");
    await field.press("Enter");
    await expect(page.getByTestId("node-port-name-error")).toHaveText('Port "RESULT" already exists on stim.');
    await field.fill("2nd");
    await field.press("Enter");
    await expect(page.getByTestId("node-port-name-error")).toContainText('Invalid port name "2nd"');
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "3-refused.png") });
    expect(readFileSync(file, "utf8")).toBe(before);
    // Keys typed in the field are the name's: Backspace didn't delete the node.
    await field.press("Backspace");
    await expect(canvasNode(page, "stim")).toHaveCount(1);

    // A good name: in the code and on the node.
    await field.fill("echo");
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "2-editing.png") });
    await field.press("Enter");
    const line = "stim = pnl.TransferMechanism(name='stim', input_shapes=2, output_ports=['RESULT', 'echo'])";
    await expect.poll(() => readFileSync(file, "utf8"), { timeout: 60_000 }).toContain(line);
    await expect.poll(() => editorText(page)).toContain(line);
    await expect(portName(page, "stim", "output", "echo")).toBeVisible({ timeout: 30_000 });
    await expect(field).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "4-renamed.png") });

    // One Undo takes it back.
    await page.getByTestId("undo-button").click();
    await expect.poll(() => editorText(page), { timeout: 30_000 }).toContain("output_ports=['RESULT', 'copy']");
    await expect(portName(page, "stim", "output", "copy")).toBeVisible({ timeout: 30_000 });
  });

  test("on a read-only model a port's name says why it can't be renamed, on the graph and in the Inspector (#867)", async ({ page }) => {
    test.setTimeout(120_000);
    const file = await openModel(page, `# PsyNeuView: protected\n${MODEL}`);
    await expand(page, "stim");
    const why = "Read only: save a copy to rename ports";
    const notice = page.getByTestId("notification-message").filter({ hasText: why });

    // Hovering says why; no rename is offered.
    const copy = portName(page, "stim", "output", "copy");
    await expect(copy).toBeVisible({ timeout: 30_000 });
    await expect(copy).toHaveAttribute("data-tip", why);
    await expect(copy).toHaveAttribute("data-rename-blocked", "read-only");
    await copy.hover();
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "5-read-only.png") });

    // A double-click says it again briefly, with Save a copy as…, and neither
    // opens a field nor folds the node.
    const before = readFileSync(file, "utf8");
    await copy.dblclick();
    await expect(notice).toBeVisible();
    await expect(page.getByTestId("read-only-rename-save-copy")).toHaveText("Save a copy as…");
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "6-read-only-double-click.png") });
    await expect(page.getByTestId("node-port-name-input")).toHaveCount(0);
    await expect(copy).toBeVisible();
    expect(readFileSync(file, "utf8")).toBe(before);

    // The Inspector's name is the same: text that says why, not a field.
    await page.getByTestId("read-only-rename-save-copy").click();
    await expect(notice).toHaveCount(0);
    await page.keyboard.press("Escape"); // the Save a copy dialog it opened
    await canvasNode(page, "stim").first().click();
    const inInspector = page.getByTestId("panel-inspector").getByTestId("port-name-copy");
    await expect(inInspector).toBeVisible({ timeout: 30_000 });
    await expect(inInspector).toHaveAttribute("data-tip", why);
    await expect(page.getByTestId("panel-inspector").locator("input[data-testid^='port-name-']")).toHaveCount(0);
    await inInspector.dblclick();
    await expect(notice).toBeVisible();
    expect(readFileSync(file, "utf8")).toBe(before);
  });
});
