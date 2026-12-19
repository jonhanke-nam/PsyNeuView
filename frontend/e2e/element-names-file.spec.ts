/**
 * The element-names file: `.elements.yaml`, and the old `.labels.yaml` (#459).
 *
 * PsyNeuLink's labels own the word "labels", so the sidecar that names the
 * elements of a value is `<model>.elements.yaml`, and the model card's row
 * for it reads "Element names" (#606; it was the code editor header's picker). A model whose file still has the old name
 * keeps working: its element names show, and saving writes that same file,
 * never a new one beside it. A model with no file yet gets the new name.
 */
import { mutatingTest as test, expect, openModelCard } from "./test-base";
import type { Page } from "@playwright/test";
import { fixturePath } from "./fixtures";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import yaml from "js-yaml";

async function openFromPath(page: Page, model: string) {
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
}

/** Every sidecar file name in the model's folder and its hidden .psyneuview folder. */
function sidecarNames(dir: string): string[] {
  const hidden = path.join(dir, ".psyneuview");
  return [...readdirSync(dir), ...(existsSync(hidden) ? readdirSync(hidden) : [])].filter((n) => n.endsWith(".yaml"));
}

test.describe("element-names file (#459) @ci", () => {
  test("an old .labels.yaml is read and kept; the picker says Element names", async ({ page }) => {
    const dir = mkdtempSync(path.join(tmpdir(), "elements459-"));
    const model = path.join(dir, "single_transfer.py");
    copyFileSync(fixturePath("single_transfer"), model);
    // The fixture's sidecar is an old-named one: element_names [first_unit, second_unit].
    copyFileSync(fixturePath("single_transfer").replace(/\.py$/, ".labels.yaml"), path.join(dir, "single_transfer.labels.yaml"));

    await openFromPath(page, model);
    const card = await openModelCard(page);
    const row = card.getByTestId("model-card-element-names");
    await expect(row).toContainText("Element names", { timeout: 30_000 });
    await expect(row.getByTestId("sidecar-variant-button")).toHaveText(/Main/);
    await expect(card).not.toContainText("Labels");
    await page.keyboard.press("Escape");

    // The old file is what the model reads ...
    const sidecar = await (
      await page.request.post("/api/model/sidecar", { data: { file_path: model, kind: "labels" } })
    ).json();
    expect(sidecar.name).toBe("single_transfer.labels.yaml");
    expect((yaml.load(sidecar.content) as any).solo.element_names).toEqual(["first_unit", "second_unit"]);

    // ... and what a save writes: no new file appears beside it.
    const next = { solo: { element_names: ["left", "right"] } };
    const saved = await page.request.post("/api/model/save-labels", { data: { file_path: model, labels: next } });
    expect(saved.ok()).toBe(true);
    expect(yaml.load(readFileSync(path.join(dir, "single_transfer.labels.yaml"), "utf8"))).toEqual(next);
    expect(sidecarNames(dir)).toEqual(["single_transfer.labels.yaml"]);
  });

  test("a model with no element-names file gets .elements.yaml", async ({ page }) => {
    const dir = mkdtempSync(path.join(tmpdir(), "elements459-"));
    const model = path.join(dir, "single_transfer.py");
    copyFileSync(fixturePath("single_transfer"), model);
    await openFromPath(page, model);
    const next = { solo: { element_names: ["left", "right"] } };
    const saved = await page.request.post("/api/model/save-labels", { data: { file_path: model, labels: next } });
    expect(saved.ok()).toBe(true);
    expect(sidecarNames(dir)).toEqual(["single_transfer.elements.yaml"]);
  });
});
