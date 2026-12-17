/**
 * Save a converted copy as… (#806). A model that can't be changed where it is
 * (here, a file in the PsyNeuLink that PsyNeuView installed) offers a converted
 * copy where Convert would be; a file in your own PsyNeuLink checkout warns,
 * before converting, that it changes PsyNeuLink's own file, and offers the
 * copy instead. The original is never changed by a copy.
 */
import { readFileSync, writeFileSync } from "fs";
import path from "path";
import type { Page } from "@playwright/test";
import { mutatingTest as test, expect } from "./test-base";
import { checkoutTree, declareInstall, openModelFromPath } from "./pnl-install";

const SCRIPT = `import psyneulink as pnl

a = pnl.TransferMechanism(name='a', input_shapes=[2], function=pnl.Linear(slope=2))
b = pnl.TransferMechanism(name='b', input_shapes=[2])
p = pnl.MappingProjection(name='p', sender=a, receiver=b, matrix=[[1, 2], [3, 4]])
comp = pnl.Composition(name='comp', pathways=[a, p, b])
`;

function scriptIn(label: string) {
  const tree = checkoutTree(label);
  writeFileSync(tree.model, SCRIPT);
  return tree;
}

async function saveConvertedCopy(page: Page, name: string) {
  const dialog = page.getByTestId("save-copy-dialog");
  await expect(dialog).toContainText("Save a converted copy as…");
  await expect(dialog.getByTestId("save-copy-convert-note")).toContainText("every line of the model is kept");
  await dialog.locator("input").fill(name);
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/models/save-as"));
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  const reply = await (await saved).json();
  await expect(page.getByTestId("notification").filter({ hasText: "Saved a converted copy" })).toBeVisible({ timeout: 60_000 });
  return reply.file_path as string;
}

test.describe("Save a converted copy as… (#806)", { tag: "@ci" }, () => {
  test("a read-only model: the copy is converted and opened, and the original stays as it was", async ({ page }) => {
    test.setTimeout(180_000);
    const { root, model } = scriptIn("pypi806");
    await declareInstall(page, "pypi", root);
    try {
      await openModelFromPath(page, model);
      await page.getByTestId("model-title").click();
      await expect(page.getByTestId("model-card-format")).toContainText("can't be converted where it is");
      await expect(page.getByTestId("model-card-convert")).toHaveCount(0);
      await page.getByTestId("model-card-convert-copy").click();
      const copy = await saveConvertedCopy(page, "converted_806");
      expect(path.basename(copy)).toBe("converted_806.py");
      const text = readFileSync(copy, "utf8");
      expect(text).toContain("# PsyNeuLink Model File");
      for (const line of SCRIPT.split("\n")) expect(text.split("\n")).toContain(line);
      await expect(page.getByTestId("model-title")).toContainText("converted_806");
      expect(readFileSync(model, "utf8")).toBe(SCRIPT);
    } finally {
      await declareInstall(page, null);
    }
  });

  test("your own checkout: the warning names it, and both Convert and the copy work", async ({ page }) => {
    test.setTimeout(180_000);
    const { root, model } = scriptIn("own806");
    await declareInstall(page, "local", root);
    try {
      await openModelFromPath(page, model);
      await page.getByTestId("model-title").click();
      await page.getByTestId("model-card-convert").click();
      const dialog = page.getByTestId("convert-confirm-dialog");
      const warning = dialog.getByTestId("convert-checkout-warning");
      await expect(warning).toContainText("inside your PsyNeuLink checkout at");
      await expect(warning).toContainText(path.basename(root));

      await dialog.getByTestId("convert-copy-instead").click();
      await expect(dialog).toHaveCount(0);
      const copy = await saveConvertedCopy(page, "own_copy_806");
      expect(readFileSync(copy, "utf8")).toContain("# PsyNeuLink Model File");
      expect(readFileSync(model, "utf8")).toBe(SCRIPT);

      // Back to the checkout's file: Convert itself changes it.
      await openModelFromPath(page, model);
      await page.getByTestId("model-title").click();
      await page.getByTestId("model-card-convert").click();
      await page.getByTestId("convert-confirm-dialog").getByRole("button", { name: "Convert", exact: true }).click();
      await expect(page.getByTestId("notification").filter({ hasText: "are the same" })).toBeVisible({ timeout: 60_000 });
      expect(readFileSync(model, "utf8")).toContain("# PsyNeuLink Model File");
    } finally {
      await declareInstall(page, null);
    }
  });
});
