/**
 * A label isn't flagged as wrong while it's still being typed (#542).
 *
 * Opens models/custom/stroop_with_labels.py, whose task input takes
 * 'color naming' or 'word reading'. Typing `co` shows the label it may
 * become as a hint, not an error, and Run says to finish the label rather
 * than to fix anything. The error shows once the typing pauses or the field
 * loses focus, and at once for text no label begins with. Run is on only
 * when every input is valid.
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

test("a half-typed label shows a hint, and is flagged only on a pause, on leaving, or when no label fits", { tag: "@ci" }, async ({ page }) => {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "labels542-"));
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

  await page.getByTestId("tab-run").click();
  const panel = page.getByTestId("run-panel");
  const run = panel.getByRole("button", { name: /Run Model/ });
  const field = panel.getByTestId("run-trial-input-task_input-1");
  const error = panel.getByTestId("run-trial-input-error-task_input-1");
  const hint = panel.getByTestId("run-trial-input-hint-task_input-1");
  const unfinished = panel.getByTestId("run-inputs-unfinished");
  await expect(run).toBeEnabled();

  // Half way through `color naming`: a hint, no error, and Run says why it's off.
  await field.fill("");
  await field.pressSequentially("co");
  await expect(hint).toHaveText("… color naming");
  await expect(error).toHaveCount(0);
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
  await expect(panel.getByText(/Some inputs don't fit/)).toHaveCount(0);
  await expect(unfinished).toHaveText("Finish typing the label to run.");
  await expect(run).toBeDisabled();
  await expect(run).toHaveAttribute("data-tip", "Finish typing the label first");
  if (SHOTS) await panel.screenshot({ path: path.join(SHOTS, "label-typing-hint.png") });

  // A pause in the typing flags it.
  await expect(error).toBeVisible({ timeout: 5_000 });
  await expect(hint).toHaveCount(0);
  await expect(run).toHaveAttribute("data-tip", "Fix the highlighted inputs first");

  // Finishing the label makes it valid, and Run comes back on.
  await field.pressSequentially("lor naming");
  await expect(panel.getByTestId("run-trial-label-value-task_input-1")).toHaveText("= [1, 0]");
  await expect(error).toHaveCount(0);
  await expect(run).toBeEnabled();

  // Text that no label begins with is flagged at once.
  await field.fill("");
  await field.pressSequentially("cx");
  await expect(error).toBeVisible({ timeout: 500 });
  await expect(error).toContainText(`"cx" isn't a label of this port`);

  // Leaving a half-typed label flags it.
  await field.fill("");
  await field.pressSequentially("wo");
  await expect(hint).toHaveText("… word reading");
  await field.blur();
  await expect(error).toBeVisible({ timeout: 500 });
  await expect(run).toBeDisabled();
});
