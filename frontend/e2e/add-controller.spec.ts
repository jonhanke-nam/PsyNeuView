/**
 * Add a controller to this composition… (#658).
 *
 * A DDM model with no controller. The canvas menu's "Add a controller to this
 * composition…" opens the dialog; it monitors the DECISION's probability of
 * the upper threshold and controls its threshold, trying 0.5, 1 and 2. Adding
 * it writes PsyNeuLink's add_controller, the canvas draws the controller, a
 * run shows the threshold chosen on each trial, and one Undo takes the
 * controller back out.
 *
 * With PNV_REVIEW_SHOTS=<folder>, it also saves the review screenshots there.
 */
import { mutatingTest as test, expect, closePalette, clickCanvasNode } from "./test-base";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";

type Page = import("@playwright/test").Page;

const MODEL = `import psyneulink as pnl

# Mechanisms
stim = pnl.TransferMechanism(name='STIM')
decision = pnl.DDM(
    name='DECISION',
    function=pnl.DriftDiffusionAnalytical(),
    output_ports=[pnl.DECISION_VARIABLE, pnl.RESPONSE_TIME, pnl.PROBABILITY_UPPER_THRESHOLD],
)

# Compositions
comp = pnl.Composition(name='comp', pathways=[[stim, decision]])

inputs = {stim: [[0.5], [1.0], [0.25]]}
`;

const SHOTS = process.env.PNV_REVIEW_SHOTS;
let shot = 0;
async function review(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  shot += 1;
  await page.screenshot({ path: path.join(SHOTS, `${String(shot).padStart(2, "0")}-${name}.png`) });
}

const source = (page: Page) =>
  page.evaluate(() => (window as unknown as { __pnvStalenessTest: { state: () => { source: string } } }).__pnvStalenessTest.state().source);

test.describe("add a controller to a composition (#658)", { tag: "@ci" }, () => {
  test("add one with one control signal, run, see the allocation, Undo removes it", async ({ page }) => {
    test.setTimeout(180_000);
    const dir = mkdtempSync(path.join(tmpdir(), "add-controller-658-"));
    const file = path.join(dir, "ddm_threshold.py");
    writeFileSync(file, MODEL);

    await page.goto("/");
    await closePalette(page);
    await page.getByTestId("open-menu").click();
    await page.getByTestId("open-menu-open-from-path").click();
    const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
    await prompt.fill(file);
    await prompt.press("Enter");
    await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
    await expect(page.locator('.react-flow__node[data-id^="DECISION"]').first()).toBeVisible({ timeout: 60_000 });
    // The Run tab, open from the start.
    const panel = page.getByTestId("run-panel");
    if (!(await panel.isVisible())) await page.getByRole("button", { name: "Run", exact: true }).click();
    await expect(panel).toBeVisible();
    await review(page, "model-without-controller");

    // The canvas menu, for the composition the graph shows.
    const pane = (await page.locator(".react-flow__pane").boundingBox())!;
    await page.mouse.click(pane.x + pane.width - 40, pane.y + 40, { button: "right" });
    const item = page.getByTestId("canvas-menu-controller");
    await expect(item).toHaveText("Add a controller to this composition…");
    await review(page, "canvas-menu");
    await item.click();

    const dialog = page.getByTestId("controller-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("controller-save")).toBeDisabled();

    await dialog.getByTestId("controller-add-monitor").click();
    await dialog.getByTestId("controller-monitor-node-0").selectOption("decision");
    await dialog.getByTestId("controller-monitor-port-0").selectOption("PROBABILITY_UPPER_THRESHOLD");
    await dialog.getByTestId("controller-add-signal").click();
    await dialog.getByTestId("controller-signal-node-0").selectOption("decision");
    await dialog.getByTestId("controller-signal-param-0").selectOption("threshold");
    await dialog.getByTestId("controller-signal-values-0").fill("0.5, 1, 2");
    // One single-number output: PsyNeuLink's default objective applies.
    await expect(dialog.getByTestId("controller-objective-default")).toBeChecked();
    await expect(dialog.getByTestId("controller-combinations")).toContainText("3 combinations");
    await review(page, "dialog-filled");

    const written = page.waitForResponse((r) => r.url().endsWith("/api/model/structural-change") && r.ok());
    await dialog.getByTestId("controller-save").click();
    await written;
    await expect(dialog).toHaveCount(0);

    // PsyNeuLink's own code, and the controller drawn on the canvas.
    await expect.poll(() => source(page)).toContain("comp.add_controller(comp_controller)");
    expect(await source(page)).toContain("pnl.ControlSignal(modulates=('threshold', decision), allocation_samples=[0.5, 1.0, 2.0])");
    const ctrlNode = page.locator('.react-flow__node[data-id^="comp_controller"]');
    await expect(ctrlNode).toBeVisible({ timeout: 30_000 });
    // Its monitored output goes straight into it (no objective mechanism),
    // drawn as show_graph draws it.
    await expect(page.locator('.react-flow__edge[data-id*="PROBABILITY_UPPER_THRESHOLD"], .react-flow__edge[data-testid*="PROBABILITY_UPPER_THRESHOLD"]').first()).toBeAttached();
    await review(page, "controller-on-canvas");

    // Run: each trial says what the controller chose.
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith("/api/model/run") && r.ok(), { timeout: 60_000 }),
      panel.getByRole("button", { name: "Run Model" }).click(),
    ]);
    const allocation = panel.getByTestId("run-trial-1-control");
    await expect(allocation).toBeVisible({ timeout: 30_000 });
    // The chosen value is one of those offered.
    await expect(allocation).toHaveText(/DECISION threshold\s*(0\.5|1|2)$/);
    await allocation.scrollIntoViewIfNeeded();
    // No warning for the controller: not on loading, not from the run.
    await expect(page.getByTestId("diagnostics-warning-count")).toHaveCount(0);
    await expect(panel.getByText(/were not specified for GridSearch/)).toHaveCount(0);
    await review(page, "run-shows-allocation");

    // The Inspector now offers Edit controller… and Remove controller.
    await page.mouse.click(pane.x + pane.width - 40, pane.y + 40, { button: "right" });
    await expect(page.getByTestId("canvas-menu-controller")).toHaveText("Edit controller…");
    await expect(page.getByTestId("canvas-menu-remove-controller")).toBeVisible();
    await page.keyboard.press("Escape");

    // One Undo takes the whole controller out.
    // (A re-fit of the canvas, when the run's results resized it, is a view
    // step of its own and comes first: #533.)
    const undo = page.getByTestId("undo-button");
    if (/re-fit/.test((await undo.getAttribute("data-tip")) ?? "")) await undo.click();
    await expect(undo).toHaveAttribute("data-tip", /Added the controller of comp/);
    await undo.click();
    await expect.poll(() => source(page)).not.toContain("add_controller");
    await expect(ctrlNode).toHaveCount(0, { timeout: 30_000 });
    await review(page, "after-undo");
  });
  test("Edit controller… opens on the model's own controller, and picks an output on the graph", async ({ page }) => {
    test.setTimeout(180_000);
    const dir = mkdtempSync(path.join(tmpdir(), "edit-controller-658-"));
    const file = path.join(dir, "stroop_with_control.py");
    writeFileSync(file, readFileSync(path.resolve(import.meta.dirname, "../../backend/demos/stroop_with_control.py"), "utf8"));

    await page.goto("/");
    await closePalette(page);
    await page.getByTestId("open-menu").click();
    await page.getByTestId("open-menu-open-from-path").click();
    const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
    await prompt.fill(file);
    await prompt.press("Enter");
    await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
    await expect(page.locator('.react-flow__node[data-id^="CONTROL"]').first()).toBeVisible({ timeout: 60_000 });
    const before = await source(page);

    // The Inspector, with nothing selected, shows the composition's controller.
    await page.getByTestId("tab-inspector").click();
    const section = page.getByTestId("inspector-controller");
    await expect(section).toContainText("CONTROL");
    await expect(section).toContainText("Controls TASK gain");
    await review(page, "inspector-controller-section");
    await section.getByTestId("inspector-controller-open").click();

    const dialog = page.getByTestId("controller-dialog");
    await expect(dialog).toContainText("Edit the controller of");
    // A hand-written controller (a ControlMechanism with an Energy objective)
    // would be replaced; the dialog says so.
    await expect(dialog.getByTestId("controller-replaces-note")).toContainText("Energy");
    await expect(dialog.getByTestId("controller-monitor-node-0")).toHaveValue("output");
    await expect(dialog.getByTestId("controller-signal-node-0")).toHaveValue("task");
    await expect(dialog.getByTestId("controller-signal-param-0")).toHaveValue("gain");
    await review(page, "edit-dialog");

    // Pick on the graph: the dialog steps aside; a click on DECISION adds it.
    await dialog.getByTestId("controller-pick-on-graph").click();
    await expect(page.getByTestId("controller-pick-bar")).toBeVisible();
    await review(page, "picking-on-the-graph");
    await clickCanvasNode(page, "DECISION");
    await expect(dialog.getByTestId("controller-monitor-node-1")).toHaveValue("decision");
    await review(page, "picked-decision");

    // Escape closes it, and nothing was written.
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    expect(await source(page)).toBe(before);
  });
});
