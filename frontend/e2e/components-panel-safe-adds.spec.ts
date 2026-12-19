/**
 * Nothing in the Components panel breaks a model (#608 decisions; #618,
 * #619, #620, #621, #624).
 *
 * - #618: clicking a projection picks it up; the next click names the node
 *   that receives it, the one after the node that sends it, with a hint at
 *   each step, and Esc cancels.
 * - #619: no Ports in the panel or the strip, even with Show ports on.
 * - #620: the parts PsyNeuLink usually builds (learning mechanisms, the
 *   optimisation controller, EM storage) are listed only with Settings ▸
 *   Appearance ▸ Components panel ▸ Show advanced components on, in an
 *   Advanced group, each saying what usually creates it; a
 *   ParameterEstimationComposition asks for its three values first, and
 *   Cancel adds nothing.
 * - #621: Angle isn't listed: PsyNeuLink deprecated it for
 *   HypersphericalToCartesian, which is.
 * - #624: on a read-only model the add actions are greyed.
 *
 * The backend test test_components_panel_adds.py adds every item to a fresh
 * model; this spec checks what the panel does with them.
 */
import { readOnlyTest as test, expect } from "./test-base";
import { readFileSync, writeFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fixturePath } from "./fixtures";
import { checkoutTree, declareInstall, openModelFromPath } from "./pnl-install";

type Page = import("@playwright/test").Page;

async function open(page: Page, extra: Record<string, string> = {}, fixture: "two_mech_projection" | "two_input_nodes" = "two_mech_projection"): Promise<string> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript((extra) => {
    localStorage.setItem("psyneuview.components.start", "open");
    for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
  }, extra);
  const dir = mkdtempSync(path.join(tmpdir(), "panel-safe-"));
  const file = path.join(dir, `${fixture}.py`);
  writeFileSync(file, readFileSync(fixturePath(fixture), "utf8"));
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await prompt.press("Enter");
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  return file;
}

const search = (page: Page, q: string) => page.getByPlaceholder("Search components…").fill(q);
const row = (page: Page, type: string) => page.locator(`[data-testid="palette-item"][data-type="${type}"]`);
const node = (page: Page, name: string) => page.locator(".react-flow__node").filter({ hasText: name }).first();

test.describe("Nothing in the Components panel breaks a model (#618, #619, #620, #621, #624)", { tag: "@ci" }, () => {
  const projections = (file: string) => readFileSync(file, "utf8").match(/pnl\.MappingProjection\(/g)?.length ?? 0;
  const pickMapping = async (page: Page) => {
    await search(page, "MappingProjection");
    await row(page, "MappingProjection").first().click();
  };

  test("#618: by default the sender is clicked first, then the receiver; a refused way says why; Esc cancels", async ({ page }) => {
    test.setTimeout(120_000);
    const file = await open(page);
    await pickMapping(page);
    const hint = page.getByTestId("place-component-hint");
    await expect(hint).toContainText("Click the node that sends this projection");
    // A click on empty canvas keeps waiting for a node.
    const pane = (await page.locator(".react-flow__pane").boundingBox())!;
    await page.mouse.click(pane.x + 20, pane.y + pane.height - 20);
    await expect(hint).toBeVisible();
    await node(page, "sender_mech").click();
    const next = page.getByTestId("projection-sender-hint");
    await expect(next).toContainText("Now click the node that receives this projection from sender_mech");
    // sender_mech → receiver_mech exists already: refused, with PsyNeuLink's reason; still waiting.
    await node(page, "receiver_mech").click();
    await expect(page.getByText(/Can't connect sender_mech to receiver_mech with a MappingProjection: sender_mech is already connected/)).toBeVisible({ timeout: 30_000 });
    await expect(next).toBeVisible();
    // Esc cancels, and nothing was written.
    await page.keyboard.press("Escape");
    await expect(next).toHaveCount(0);
    expect(projections(file)).toBe(1);
    // receiver_mech → sender_mech: made.
    await pickMapping(page);
    await node(page, "receiver_mech").click();
    await node(page, "sender_mech").click();
    await expect.poll(() => projections(file), { timeout: 30_000 }).toBe(2);
    expect(readFileSync(file, "utf8")).toMatch(/sender=receiver_mech,\s*receiver=sender_mech|receiver_mech_to_sender_mech/);
    await expect(page.getByText(/broke the model/)).toHaveCount(0);
  });

  test("#618: Receiver, then sender (the setting) asks for the receiver first", async ({ page }) => {
    test.setTimeout(120_000);
    const file = await open(page, { "psyneuview.graph.projectionOrder": "receiverFirst" });
    await pickMapping(page);
    await expect(page.getByTestId("place-component-hint")).toContainText("Click the node that receives this projection");
    await node(page, "sender_mech").click();
    await expect(page.getByTestId("projection-sender-hint")).toContainText("Now click the node that sends this projection into sender_mech");
    await node(page, "receiver_mech").click();
    await expect.poll(() => projections(file), { timeout: 30_000 }).toBe(2);
    expect(readFileSync(file, "utf8")).toMatch(/receiver_mech_to_sender_mech/);
  });

  test("#618: Either order works the direction out, and asks when both ways connect", async ({ page }) => {
    test.setTimeout(150_000);
    // One way only: sender_mech → receiver_mech exists, so it goes the other way.
    const file = await open(page, { "psyneuview.graph.projectionOrder": "either" });
    await pickMapping(page);
    await expect(page.getByTestId("place-component-hint")).toContainText("Click either node this projection");
    await node(page, "sender_mech").click();
    await expect(page.getByTestId("projection-sender-hint")).toContainText("Now click the other node");
    await node(page, "receiver_mech").click();
    await expect.poll(() => projections(file), { timeout: 30_000 }).toBe(2);
    expect(readFileSync(file, "utf8")).toMatch(/receiver_mech_to_sender_mech/);
  });

  test("#618: Either order with two unconnected nodes asks which way", async ({ page }) => {
    test.setTimeout(150_000);
    const file = await open(page, { "psyneuview.graph.projectionOrder": "either" }, "two_input_nodes");
    await pickMapping(page);
    await node(page, "input_a").click();
    await node(page, "input_b").click();
    const chooser = page.getByTestId("projection-direction-chooser");
    await expect(chooser).toBeVisible({ timeout: 30_000 });
    await expect(chooser.getByTestId("projection-direction-option")).toHaveText(["input_a → input_b", "input_b → input_a"]);
    await chooser.getByRole("menuitem", { name: "input_b → input_a" }).click();
    await expect.poll(() => readFileSync(file, "utf8"), { timeout: 30_000 }).toMatch(/input_b_to_input_a/);
  });

  test("#618: a projection dropped on a node makes it the first end, in the set order", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page);
    await search(page, "MappingProjection");
    await row(page, "MappingProjection").first().dragTo(node(page, "receiver_mech"));
    await expect(page.getByTestId("projection-sender-hint")).toContainText("receives this projection from receiver_mech");
    await page.keyboard.press("Escape");
  });

  test("#619: no Ports in the panel or the strip, even with Show ports on", async ({ page }) => {
    await open(page, { "psyneuview.graph.showPorts": "true" });
    await expect(page.getByText("Ports", { exact: true })).toHaveCount(0);
    await search(page, "InputPort");
    await expect(row(page, "InputPort")).toHaveCount(0);
    await search(page, "");
    await page.getByTestId("palette-fold").click();
    await expect(page.getByTestId("palette-category")).toHaveCount(5);
    await expect(page.locator('[data-testid="palette-category"][data-category="ports"]')).toHaveCount(0);
  });

  const ADVANCED = ["LearningMechanism", "AutoAssociativeLearningMechanism", "KohonenLearningMechanism", "EMStorageMechanism", "OptimizationControlMechanism"];

  test("#620: advanced components are hidden until Show advanced components is on", async ({ page }) => {
    await open(page);
    await search(page, "Mechanism");
    await expect(row(page, "TransferMechanism").first()).toBeVisible();
    for (const t of ADVANCED) await expect(row(page, t), t).toHaveCount(0);
    // The setting, in Settings ▸ Appearance ▸ Components panel, shows them at once.
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-section-appearance").click();
    const box = page.getByTestId("setting-components-show-advanced");
    await expect(box).not.toBeChecked();
    await expect(box.locator("xpath=..")).toContainText("Show advanced components (parts PsyNeuLink usually builds for you)");
    await box.check();
    await page.keyboard.press("Escape");
    for (const t of ADVANCED) await expect(row(page, t).first(), t).toBeVisible();
  });

  test("#620: on, they sit in an Advanced group, each saying what usually creates it", async ({ page }) => {
    await open(page, {
      "psyneuview.components.showAdvanced": "true",
      psyneuview_palette_expanded: JSON.stringify(["mechanisms", "mechanisms.advanced"]),
    });
    // #706: a fold like every group.
    await expect(page.getByTestId("palette-sidebar").getByRole("button", { name: /^Advanced \(5\)$/ })).toBeVisible();
    await expect(row(page, "LearningMechanism").first()).toHaveAttribute("data-tip", /Usually created by Add learning to this pathway…$/);
    await expect(row(page, "OptimizationControlMechanism").first()).toHaveAttribute("data-tip", /Usually created by Add a controller to this composition…$/);
    await expect(row(page, "EMStorageMechanism").first()).toHaveAttribute("data-tip", /Created inside an EM Composition$/);
  });

  test("#620: Parameter Estimation asks for its three values first", async ({ page }) => {
    test.setTimeout(120_000);
    const file = await open(page);
    const before = readFileSync(file, "utf8");
    await search(page, "ParameterEstimation");
    await row(page, "ParameterEstimationComposition").first().click();
    const pane = (await page.locator(".react-flow__pane").boundingBox())!;
    await page.mouse.click(pane.x + pane.width - 80, pane.y + pane.height - 80);
    const dialog = page.getByTestId("pec-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("dialog-header")).toContainText("ParameterEstimationComposition");
    // Cancel adds nothing.
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    expect(readFileSync(file, "utf8")).toBe(before);
    // Answered, it is written after the model, wrapping it.
    await row(page, "ParameterEstimationComposition").first().click();
    await page.mouse.click(pane.x + pane.width - 80, pane.y + pane.height - 80);
    await expect(dialog.getByTestId("pec-add")).toBeDisabled();
    // Written the way this PsyNeuLink wants it, as the dialog says (#893).
    const { pec_parameter_spaces } = await (await page.request.get("/api/palette/availability")).json();
    const parameters = pec_parameter_spaces === "dict"
      ? `{("slope", sender_mech): {'bounds': (1, 2)}}`
      : '{("slope", sender_mech): [1, 2]}';
    await expect(dialog.getByTestId("pec-parameters")).toHaveAttribute(
      "placeholder", pec_parameter_spaces === "dict" ? /'bounds'/ : /\[1, 2\]/,
    );
    await dialog.getByTestId("pec-parameters").fill(parameters);
    await dialog.getByTestId("pec-outcome_variables").fill("[receiver_mech]");
    await expect(dialog.getByTestId("pec-optimization_function")).toHaveValue(/PECOptimizationFunction/);
    await dialog.getByTestId("pec-add").click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => readFileSync(file, "utf8"), { timeout: 30_000 }).toMatch(/pnl\.ParameterEstimationComposition\(/);
    const text = readFileSync(file, "utf8");
    expect(text).toMatch(/model=\w+,/);
    expect(text).not.toMatch(/add_node\(New_ParameterEstimationComposition/);
    await expect(page.getByText(/broke the model/)).toHaveCount(0);
  });

  test("#620: an item this PsyNeuLink can't make is greyed, its tooltip saying why", async ({ page }) => {
    await open(page);
    const { unavailable } = await (await page.request.get("/api/palette/availability")).json();
    test.skip(!("KohonenMechanism" in unavailable), "this PsyNeuLink can make a KohonenMechanism");
    await search(page, "KohonenMechanism");
    const r = row(page, "KohonenMechanism").first();
    await expect(r).toHaveAttribute("data-unavailable", "true");
    await expect(r).toHaveAttribute("data-tip", /KohonenMechanism\)? — Not available: a PsyNeuLink 0\.\d+ bug/);
    await r.click();
    await expect(page.getByTestId("place-component-hint")).toHaveCount(0);
    await expect(page.getByText(/KohonenMechanism: Not available: a PsyNeuLink 0\.\d+ bug/)).toBeVisible();
  });

  test("#621: Angle (deprecated) isn't listed; HypersphericalToCartesian, its replacement, is", async ({ page }) => {
    await open(page);
    await search(page, "Angle");
    await expect(row(page, "Angle")).toHaveCount(0);
    await search(page, "HypersphericalToCartesian");
    await expect(row(page, "HypersphericalToCartesian")).toHaveCount(1);
  });
});

test("#624: on a read-only model the add actions are greyed", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => localStorage.setItem("psyneuview.components.start", "open"));
  const { root, model } = checkoutTree("panel-624");
  try {
    await declareInstall(page, "github", root);
    await openModelFromPath(page, model);
    await search(page, "TransferMechanism");
    const r = row(page, "TransferMechanism").first();
    expect(Number(await r.evaluate((e) => getComputedStyle(e).opacity))).toBeLessThan(0.6);
    // A click picks nothing up.
    await r.click();
    await expect(page.getByTestId("place-component-hint")).toHaveCount(0);
    // Why, and what helps, is components-read-only-box.spec.ts's (#767).
    await expect(page.getByTestId("palette-read-only-box")).toBeVisible();
  } finally {
    await declareInstall(page, null);
  }
});
