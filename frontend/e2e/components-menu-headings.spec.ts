/**
 * Components menu: every group a fold (#695, as the owner revised it in #706).
 *
 * - The owner's decision on #706: every group is a fold, with no headings.
 *   Processing ▸ Transfer lists TransferMechanism (base) and KohonenMechanism,
 *   then Recurrent as a fold of its own, so Kohonen never reads as part of
 *   Recurrent (#695's aim).
 * - The open panel and the strip's tree are the same.
 */
import { readOnlyTest as test, expect } from "./test-base";
import { readFileSync, writeFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fixturePath } from "./fixtures";

type Page = import("@playwright/test").Page;
type Locator = import("@playwright/test").Locator;

async function open(page: Page, start: "strip" | "open", extra: Record<string, string> = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(({ start, extra }) => {
    localStorage.setItem("psyneuview.components.start", start);
    for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
  }, { start, extra });
  const dir = mkdtempSync(path.join(tmpdir(), "menu-headings-"));
  const file = path.join(dir, "two_mech_projection.py");
  writeFileSync(file, readFileSync(fixturePath("two_mech_projection"), "utf8"));
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await prompt.press("Enter");
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("palette-sidebar")).toBeVisible();
}

const fold = (root: Locator, id: string) => root.locator(`[data-testid="palette-tree-group"][data-node-id="${id}"]`);
const kids = (root: Locator, id: string) =>
  root.locator(`[data-tree-group="${id}"] > [data-testid="palette-tree-children"] > *`).evaluateAll((els) =>
    els.map((e) => e.getAttribute("data-type") ?? `▸ ${e.getAttribute("data-tree-group")}`));

/** Processing ▸ Transfer: its two components, base first, then Recurrent as a fold. */
async function expectTransferFold(root: Locator) {
  await fold(root, "mechanisms.processing.transfer").click();
  expect(await kids(root, "mechanisms.processing.transfer")).toEqual([
    "TransferMechanism", "KohonenMechanism", "▸ mechanisms.processing.transfer.recurrent",
  ]);
  await expect(root.locator('[data-tree-group="mechanisms.processing.transfer"] [data-type="TransferMechanism"]').getByTestId("palette-base-tag")).toHaveText("base");
  await expect(root.getByTestId("palette-section-heading")).toHaveCount(0);
}

test.describe("Components menu: every group a fold, no headings (#695, #706)", { tag: "@ci" }, () => {
  test("strip menu: Processing ▸ Transfer holds its components, then Recurrent as a fold", async ({ page }) => {
    await open(page, "strip");
    await page.locator('[data-testid="palette-category"][data-category="mechanisms"]').click();
    const menu = page.getByTestId("palette-compact-flyout");
    await fold(menu, "mechanisms.processing").click();
    await expectTransferFold(menu);
  });

  test("open panel: the same folds", async ({ page }) => {
    await open(page, "open", {
      psyneuview_palette_expanded: JSON.stringify(["mechanisms", "mechanisms.processing"]),
    });
    await expectTransferFold(page.getByTestId("palette-sidebar"));
  });
});
