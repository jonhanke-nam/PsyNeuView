/**
 * A port's display name is called "display name", not "label" (#459).
 *
 * PsyNeuLink's labels (`input_labels_dict`, `output_labels_dict`) name whole
 * port values, and own the word. The Inspector's per-port field from #404 is
 * display text kept in the sidecar file beside the model, so it reads
 * "display name:". Setting one still saves `display_name` to the sidecar and
 * leaves the model's code alone.
 */
import { mutatingTest as test, expect, closePalette, clickCanvasNode } from "./test-base";
import { fixturePath } from "./fixtures";
import { copyFileSync, mkdtempSync, readFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";

test.describe("Inspector port display name @ci", () => {
  test("the field reads display name and saves display_name to the sidecar", async ({ page }) => {
    // A copy, so the sidecar written here never lands beside the fixture.
    const file = path.join(mkdtempSync(path.join(tmpdir(), "portname459-")), "single_transfer.py");
    copyFileSync(fixturePath("single_transfer"), file);
    const code = readFileSync(file, "utf8");

    await page.goto("/");
    await closePalette(page);
    await page.getByTestId("open-menu").click();
    await page.getByTestId("open-menu-open-from-path").click();
    const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
    await prompt.fill(file);
    await prompt.press("Enter");

    await clickCanvasNode(page, "solo");
    await page.getByTestId("tab-inspector").click();
    const field = page.getByTestId("port-display-name-InputPort-0");
    await expect(field).toBeVisible({ timeout: 30_000 });
    // The words beside the field: "display name:", never "label:".
    const row = field.locator("xpath=..");
    await expect(row).toContainText("display name:");
    await expect(row).not.toContainText(/(^|\s)label:/);

    const saved = page.waitForResponse((r) => r.url().includes("/api/model/save-labels") && r.request().method() === "POST");
    await field.click();
    await field.fill("Stimulus");
    await field.press("Enter");
    const sent = (await saved).request().postDataJSON();
    expect(sent.labels.solo.input_ports["InputPort-0"].display_name).toBe("Stimulus");
    await expect(field).toHaveValue("Stimulus");
    // Display text only: the model's code is unchanged.
    expect(readFileSync(file, "utf8")).toBe(code);
  });
});
