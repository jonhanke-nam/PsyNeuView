/**
 * Labels wording in plain words (#544).
 *
 * Opens models/custom/stroop_with_labels.py, whose input ports are named
 * COLOR, WORD and TASK and whose labels are given to each node itself.
 * The Inspector says those labels go to the node's "first port" (with the
 * detail in a tooltip), never "port 0 (shorthand)". The Run tab names each
 * field by its port as well as its node (`color_input · COLOR`), in both
 * layouts, and the fields keep their test ids.
 */
import { mutatingTest as test, expect } from "./test-base";
import { copyFileSync, mkdtempSync, realpathSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const SHOTS = process.env.PNV_SCREENSHOT_DIR;
const MODEL = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../models/custom/stroop_with_labels.py",
);

test("labels name their port in plain words, and Run fields name their port", { tag: "@ci" }, async ({ page }) => {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "labels544-"));
  const model = path.join(dir, "stroop_with_labels.py");
  copyFileSync(MODEL, model);
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("status-bar")).toHaveCount(0, { timeout: 30_000 });

  // Inspector: the node's own labels go to its first port, said plainly.
  await page.locator('.react-flow__node[data-id="color_input"]').click();
  await page.getByTestId("tab-inspector").click();
  const port0 = page.getByTestId("labels-input-section").getByTestId("labels-input-port-0");
  await expect(port0).toContainText("COLOR");
  await expect(port0.getByTestId("labels-input-port-position-0")).toHaveText("first port");
  await expect(port0.getByTestId("labels-input-port-position-0")).toHaveAttribute("data-tip", /given to the node itself/);
  await expect(port0).not.toContainText("shorthand");
  if (SHOTS) await page.getByTestId("labels-input-section").screenshot({ path: path.join(SHOTS, "labels-first-port.png") });

  // Run tab, by trial: each row names the node and its port.
  await page.getByTestId("tab-run").click();
  const panel = page.getByTestId("run-panel");
  await page.getByRole("button", { name: "By trial", exact: true }).click();
  for (const [node, port] of [["color_input", "COLOR"], ["word_input", "WORD"], ["task_input", "TASK"]]) {
    await expect(panel.getByTestId(`run-input-port-name-${node}`).first()).toHaveText(` · ${port}`);
    // The field keeps its test id.
    await expect(panel.getByTestId(`run-trial-input-${node}-1`)).toBeVisible();
  }
  if (SHOTS) await panel.screenshot({ path: path.join(SHOTS, "run-fields-by-trial.png") });

  // By node: the header names the port too.
  await page.getByRole("button", { name: "By node", exact: true }).click();
  await expect(panel.getByTestId("run-input-header-color_input")).toContainText("color_input · COLOR");
  await expect(panel.getByTestId("run-trial-input-color_input-1")).toBeVisible();
});
