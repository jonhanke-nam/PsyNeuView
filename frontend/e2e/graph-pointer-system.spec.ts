/**
 * The computer's own pointers over the graph, as an option (#640).
 *
 * A user asked for the system's normal pointer over the graph. Settings ▸
 * Appearance ▸ Pointer ▸ Pointer in the graph view now offers "System arrow
 * and hand", beside PsyNeuView's own Arrow, Hand, Crosshair and Circle
 * (#1301, #40). Under it, with no image of ours anywhere:
 *
 *   - the canvas shows the system arrow (`default`);
 *   - a node, an edge and the edge's hit path show the system's pointing
 *     hand (`pointer`), since each can be clicked;
 *   - dragging the canvas shows the system's closed hand (`grabbing`);
 *   - a component waiting to be placed shows the system's "copy" arrow over
 *     the canvas and the nodes;
 *   - Pointer size is switched off, since the computer sizes its own
 *     pointers; and the choice is remembered across a reload.
 */
import { mutatingTest as test, expect } from "./test-base";
import type { Page } from "@playwright/test";
import { fixturePath } from "./fixtures";

async function loadModel(page: Page) {
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(fixturePath("two_mech_projection"));
  await prompt.press("Enter");
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".react-flow__edge").first()).toBeVisible();
}

const cursorOf = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => getComputedStyle(el).cursor);

/** A point on the pane with nothing drawn under it. */
async function emptyPanePoint(page: Page): Promise<{ x: number; y: number }> {
  const box = (await page.locator(".react-flow__pane").boundingBox())!;
  for (const p of [
    { x: box.x + box.width - 80, y: box.y + box.height * 0.45 },
    { x: box.x + 40, y: box.y + box.height - 40 },
    { x: box.x + box.width - 40, y: box.y + 60 },
  ]) {
    const onPane = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.classList.contains("react-flow__pane") ?? false,
      p,
    );
    if (onPane) return p;
  }
  throw new Error("no empty point on the pane");
}

test.describe("the system's own pointers over the graph (#640)", { tag: "@ci" }, () => {
  test("System arrow and hand: the arrow on the canvas, the hand on nodes and edges, grabbing while dragging, copy while placing", async ({ page }) => {
    test.setTimeout(90_000);
    await loadModel(page);

    // Chosen as a person would, in Settings ▸ Appearance.
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-section-appearance").click();
    await page.getByTestId("setting-graph-pointer").selectOption("system");
    const size = page.getByTestId("setting-graph-pointer-size");
    await expect(size, "the computer sizes its own pointers").toBeDisabled();
    await expect(page.getByTestId("graph-pointer-preview")).toContainText("Your computer's pointer");
    expect(await cursorOf(page, '[data-testid="graph-pointer-preview"]')).toBe("default");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-panel")).toBeHidden();

    // No image of ours: the system's arrow and hand.
    expect(await cursorOf(page, ".react-flow__pane")).toBe("default");
    expect(await cursorOf(page, ".react-flow__node")).toBe("pointer");
    expect(await cursorOf(page, ".react-flow__edge")).toBe("pointer");
    expect(await cursorOf(page, ".projection-edge-hit")).toBe("pointer");
    // Real controls keep theirs.
    expect(await cursorOf(page, ".react-flow__controls-button")).toBe("pointer");

    // A drag on the canvas: the system's closed hand, while the button is down.
    const at = await emptyPanePoint(page);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    for (let i = 1; i <= 4; i++) await page.mouse.move(at.x + i * 8, at.y - i * 4);
    await expect(page.locator(".react-flow__pane")).toHaveClass(/dragging/);
    expect(await cursorOf(page, ".react-flow__pane")).toBe("grabbing");
    await page.mouse.up();
    await expect(page.locator(".react-flow__pane")).not.toHaveClass(/dragging/);
    expect(await cursorOf(page, ".react-flow__pane")).toBe("default");

    // A component picked up waits for a click: the system's copy arrow.
    await page.getByPlaceholder("Search components…").fill("TransferMechanism");
    const tm = page.locator('[data-testid="palette-item"][data-type="TransferMechanism"]').first();
    await tm.click();
    await expect(tm).toHaveAttribute("data-armed", "true");
    expect(await cursorOf(page, ".react-flow__pane")).toBe("copy");
    // Keep placing (#696, the default): a click on a mechanism selects it
    // rather than placing, so over one the pointer is the plain arrow.
    expect(await cursorOf(page, ".react-flow__node-mechanismNode")).toBe("default");
    await page.keyboard.press("Escape");
    await expect(tm).not.toHaveAttribute("data-armed", "true");

    // Remembered.
    await page.reload();
    await expect(page.locator(".react-flow__pane")).toBeVisible({ timeout: 60_000 });
    expect(await cursorOf(page, ".react-flow__pane")).toBe("default");
  });
});
