/**
 * Element names survive a label edit (#538).
 *
 * Opens the labels example, models/custom/stroop_with_labels.py, with its
 * element-names side file. Adding a PsyNeuLink label in the Inspector writes
 * the model and reloads it; that reload used to drop the element names and
 * the code editor's "+1 file" badge until the model was opened again.
 */
import { mutatingTest as test, expect, clickCanvasNode } from "./test-base";
import { copyFileSync, mkdtempSync, realpathSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const SHOTS = process.env.PNV_SCREENSHOT_DIR;
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../models/custom");

test("element names and the side-file badge survive a label edit", { tag: "@ci" }, async ({ page }) => {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "names538-"));
  const model = path.join(dir, "stroop_with_labels.py");
  copyFileSync(path.join(SRC, "stroop_with_labels.py"), model);
  copyFileSync(path.join(SRC, "stroop_with_labels.elements.yaml"), path.join(dir, "stroop_with_labels.elements.yaml"));
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("status-bar")).toHaveCount(0, { timeout: 30_000 });

  // The editor's file picker lists the code and the element names file
  // (#606: it was a "+1 file" count beside it).
  const badge = page.getByTestId("code-editor-header").locator("select[data-header-name] option");
  await expect(badge).toHaveCount(2);
  await clickCanvasNode(page, "color_input");
  await page.getByTestId("tab-inspector").click();
  // #827: each name is a field now.
  const names = page.getByTestId("port-element-name-COLOR-0");
  await expect(names).toHaveValue("red_ink");
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "names-01-before-edit.png") });

  const section = page.getByTestId("labels-input-section");
  await section.getByTestId("labels-input-add-0").click();
  await section.getByTestId("labels-input-edit-name").fill("blue");
  await section.getByTestId("labels-input-edit-value").fill("[1, 1]");
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/api/model/update-labels"), { timeout: 60_000 }),
    section.getByTestId("labels-input-edit-save").click(),
  ]);
  expect(response.ok()).toBe(true);
  await expect(section.getByTestId("labels-input-row")).toHaveCount(3);

  // Still there after the reload the edit caused.
  await expect(badge).toHaveCount(2);
  await expect(names).toHaveValue("red_ink");
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "names-02-after-edit.png") });
});
