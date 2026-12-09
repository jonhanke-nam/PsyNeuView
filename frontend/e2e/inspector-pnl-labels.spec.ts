/**
 * PsyNeuLink's value labels in the Inspector (#459, step 1: view only).
 *
 * Opens a small model (backend/tests/fixtures/value_labels.py) whose
 * color_input uses the port-0 shorthand for its input and output labels and
 * whose task_demand has labels per port, one keyed by name and one by index.
 * Selecting each node shows its "Input labels" / "Output labels" sections,
 * grouped by port, one `label = value` row each; response has none and shows
 * no labels section. Screenshots go to PNV_SCREENSHOT_DIR when it is set.
 */
import { mutatingTest as test, expect } from "./test-base";
import { copyFileSync, mkdtempSync, realpathSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const FIXTURE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../backend/tests/fixtures/value_labels.py",
);
const SHOTS = process.env.PNV_SCREENSHOT_DIR;

test.use({ viewport: { width: 1600, height: 1000 } });

test("the Inspector shows a node's PsyNeuLink labels per port", { tag: "@ci" }, async ({ page }) => {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "labels459-"));
  const model = path.join(dir, "value_labels.py");
  copyFileSync(FIXTURE, model);
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await prompt.press("Enter");
  await expect(page.locator('.react-flow__node[data-id="color_input"]')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("status-bar")).toHaveCount(0, { timeout: 30_000 });

  const inspector = page.getByTestId("panel-inspector");
  // Screenshots only: a tall window so the Inspector shows whole sections.
  if (SHOTS) await page.setViewportSize({ width: 1600, height: 2000 });

  // Labels given to the node itself: its first port, input and output.
  await page.locator('.react-flow__node[data-id="color_input"]').click();
  await page.getByTestId("tab-inspector").click();
  const input = inspector.getByTestId("labels-input-section");
  await expect(input).toBeVisible({ timeout: 10_000 });
  await expect(inspector.getByTestId("labels-input-summary")).toHaveAttribute("aria-expanded", "true");
  await expect(inspector.getByTestId("labels-input-summary")).toContainText("Input labels (3)");
  const port0 = input.getByTestId("labels-input-port-0");
  // #544: plain words, with the detail in the tooltip.
  await expect(port0).toContainText("first port");
  await expect(port0).not.toContainText("shorthand");
  await expect(port0.getByTestId("labels-input-port-position-0")).toHaveAttribute("data-tip", /given to the node itself/);
  await expect(port0.getByTestId("labels-input-row")).toHaveText([
    "red = [1, 0, 0]", "green = [0, 1, 0]", "blue = [0, 0, 1]",
  ]);
  await expect(inspector.getByTestId("labels-output-section").getByTestId("labels-output-row"))
    .toHaveText(["red = [1, 0, 0]", "green = [0, 1, 0]"]);
  if (SHOTS) {
    await input.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(SHOTS, "01-app-with-labels-model.png") });
    await inspector.screenshot({ path: path.join(SHOTS, "02-inspector-shorthand-labels.png") });
  }

  // Folds closed and open again with the standard arrow.
  await inspector.getByTestId("labels-input-summary").click();
  await expect(inspector.getByTestId("labels-input-summary")).toHaveAttribute("aria-expanded", "false");
  await expect(port0).toBeHidden();
  if (SHOTS) {
    await inspector.getByTestId("labels-input-summary").scrollIntoViewIfNeeded();
    await inspector.screenshot({ path: path.join(SHOTS, "03-inspector-labels-folded.png") });
  }
  await inspector.getByTestId("labels-input-summary").click();
  await expect(port0).toBeVisible();

  // Per port: by name (port 0) and by index (port 1), names filled in.
  await page.locator('.react-flow__node[data-id="task_demand"]').click();
  const red = inspector.getByTestId("labels-input-port-0");
  const word = inspector.getByTestId("labels-input-port-1");
  await expect(red).toContainText("RED_task");
  await expect(red).not.toContainText("shorthand");
  await expect(red.getByTestId("labels-input-row")).toHaveText(["name_colour = [1, 0]", "name_word = [0, 1]"]);
  await expect(word).toContainText("WORD_task");
  await expect(word.getByTestId("labels-input-row")).toHaveText(["on = [1]", "off = [0]"]);
  await expect(inspector.getByTestId("labels-output-section")).toHaveCount(0);
  if (SHOTS) {
    await red.scrollIntoViewIfNeeded();
    await inspector.screenshot({ path: path.join(SHOTS, "04-inspector-per-port-labels.png") });
  }

  // No labels, nothing extra.
  await page.locator('.react-flow__node[data-id="response"]').click();
  await expect(inspector.getByText("response", { exact: true }).first()).toBeVisible();
  await expect(inspector.getByTestId("labels-input-section")).toHaveCount(0);
  await expect(inspector.getByTestId("labels-output-section")).toHaveCount(0);
  if (SHOTS) {
    await inspector.getByText("Scheduling", { exact: false }).first().scrollIntoViewIfNeeded().catch(() => {});
    await inspector.screenshot({ path: path.join(SHOTS, "05-inspector-no-labels.png") });
  }
});
