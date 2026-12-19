/**
 * Naming each element of a port's value in the Inspector (#827).
 *
 * The labels example, models/custom/stroop_with_labels.py, names the two
 * numbers of `color_input`'s value `red_ink` and `green_ink` in its
 * element-names file. Each is a field under its port now: saved to that file,
 * never to the code, one Undo step, and text only when the model is read only.
 * Names given here also survive a PsyNeuLink label edit (#538).
 */
import type { Page } from "@playwright/test";
import { copyFileSync, mkdtempSync, readFileSync, realpathSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";
import yaml from "js-yaml";
import { mutatingTest as test, expect, clickCanvasNode } from "./test-base";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../models/custom");
const field = (page: Page, i: number) => page.getByTestId(`port-element-name-COLOR-${i}`);

async function openExample(page: Page, { lock = false } = {}) {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "names827-"));
  const model = path.join(dir, "stroop_with_labels.py");
  const names = path.join(dir, "stroop_with_labels.elements.yaml");
  copyFileSync(path.join(SRC, "stroop_with_labels.py"), model);
  copyFileSync(path.join(SRC, "stroop_with_labels.elements.yaml"), names);
  if (lock) expect((await page.request.post("/api/model/edit-mode", { data: { file_path: model, mode: "viewOnly" } })).ok()).toBe(true);
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("status-bar")).toHaveCount(0, { timeout: 30_000 });
  await clickCanvasNode(page, "color_input");
  await page.getByTestId("tab-inspector").click();
  return { model, names, code: readFileSync(model, "utf8"), original: readFileSync(names, "utf8") };
}

const portNames = (file: string) =>
  (yaml.load(readFileSync(file, "utf8")) as any)?.color_input?.input_ports?.COLOR?.element_names ?? null;

async function rename(page: Page, i: number, name: string) {
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/model/save-labels"));
  await field(page, i).fill(name);
  await field(page, i).press("Enter");
  expect((await saved).ok()).toBe(true);
}

test.describe("element names in the Inspector (#827)", { tag: "@ci" }, () => {
  test("a field for each, saved to the element-names file, never the code; one Undo step", async ({ page }) => {
    const { model, names, code, original } = await openExample(page);
    await expect(field(page, 0)).toHaveValue("red_ink");
    await expect(field(page, 1)).toHaveValue("green_ink");

    await rename(page, 0, "red");
    expect(portNames(names)).toEqual(["red", "green_ink"]);
    // The other ports keep the shorthand, and the code isn't touched.
    expect((yaml.load(readFileSync(names, "utf8")) as any).color_input.element_names).toEqual(["red_ink", "green_ink"]);
    expect(readFileSync(model, "utf8")).toBe(code);
    await expect(field(page, 0)).toHaveValue("red");

    // Escape leaves without saving.
    await field(page, 1).fill("typo");
    await field(page, 1).press("Escape");
    await expect(field(page, 1)).toHaveValue("green_ink");
    expect(portNames(names)).toEqual(["red", "green_ink"]);

    await page.locator(".react-flow__pane").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => readFileSync(names, "utf8")).toBe(original);
    await clickCanvasNode(page, "color_input");
    await expect(field(page, 0)).toHaveValue("red_ink");
    await page.locator(".react-flow__pane").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect.poll(() => portNames(names)).toEqual(["red", "green_ink"]);
    expect(readFileSync(model, "utf8")).toBe(code);
  });

  test("names given here survive a label edit (#538)", async ({ page }) => {
    const { names } = await openExample(page);
    await rename(page, 1, "green");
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
    await expect(field(page, 1)).toHaveValue("green");
    // The editor's file picker lists the code and the one side file (#606: no "+1 file" count).
    await expect(page.getByTestId("code-editor-header").locator("select[data-header-name] option")).toHaveCount(2);
    expect(portNames(names)).toEqual(["red_ink", "green"]);
  });

  test("a locked model's names are shown, not edited", async ({ page }) => {
    await openExample(page, { lock: true });
    const row = page.getByTestId("port-element-names").first();
    await expect(row).toContainText("red_ink");
    await expect(row.locator("input")).toHaveCount(0);
    await expect(field(page, 0)).toHaveCount(0);
  });
});
