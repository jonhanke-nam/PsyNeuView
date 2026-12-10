/**
 * Components menu: headed sections and a breadcrumb that keeps the current
 * level (#695).
 *
 * - Every component sits under a heading naming its kind: in the strip's
 *   Mechanisms ▸ Processing menu, TRANSFER holds TransferMechanism (base) and
 *   KohonenMechanism, RECURRENT the four recurrent mechanisms; Kohonen no
 *   longer reads as part of Recurrent.
 * - Small subgroups (up to 6) sit in place; larger ones still open a level.
 * - The breadcrumb shows the current level in full, even squeezed.
 * - The open panel follows the same rule.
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

/** The section whose own heading (not a nested section's) reads `heading`. */
const section = (root: Locator, heading: string) =>
  root.getByTestId("palette-section").filter({
    has: root.page().locator(':scope > [data-testid="palette-section-heading"]', {
      hasText: new RegExp(`^${heading}$`),
    }),
  });
const types = (sec: Locator) =>
  sec.locator(':scope > [data-testid="palette-item"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-type")));

async function expectTransferSections(root: Locator) {
  // Headings are shown in capitals but name the kind as PsyNeuLink does.
  const transfer = section(root, "Transfer");
  await expect(transfer).toHaveCount(1);
  await expect(transfer.getByTestId("palette-section-heading")).toHaveCSS("text-transform", "uppercase");
  expect(await types(transfer)).toEqual(["TransferMechanism", "KohonenMechanism"]);
  await expect(transfer.locator('[data-type="TransferMechanism"]').getByTestId("palette-base-tag")).toHaveText("base");
  const recurrent = section(root, "Recurrent");
  await expect(recurrent).toHaveCount(1);
  expect(await types(recurrent)).toEqual([
    "RecurrentTransferMechanism", "KWTAMechanism", "LCAMechanism", "ContrastiveHebbianMechanism",
  ]);
}

/** The current level's crumb is whole: nothing of it is cut off. */
async function expectCurrentWhole(menu: Locator, label: string) {
  const current = menu.getByTestId("palette-flyout-crumb-current");
  await expect(current).toHaveText(label);
  await expect(current).toHaveAttribute("aria-current", "location");
  const { scroll, client } = await current.evaluate((e) => ({ scroll: e.scrollWidth, client: e.clientWidth }));
  expect(scroll, "the current level is not cut short").toBeLessThanOrEqual(client);
  const crumbs = await menu.getByTestId("palette-flyout-breadcrumb").boundingBox();
  const box = await current.boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(crumbs!.x + crumbs!.width + 0.5);
}

test.describe("Components menu: headed sections (#695)", { tag: "@ci" }, () => {
  test("strip menu: Processing shows TRANSFER and RECURRENT, each with its own components; no unheaded rows", async ({ page }) => {
    await open(page, "strip");
    await page.locator('[data-testid="palette-category"][data-category="mechanisms"]').click();
    const menu = page.getByTestId("palette-compact-flyout");
    // Mechanisms: Processing is large, so it still opens a level, under "Groups".
    await expect(section(menu, "Groups").getByTestId("palette-flyout-branch")).toHaveText(/^Processing/);
    await menu.getByTestId("palette-flyout-branch").filter({ hasText: "Processing" }).click();
    await expectCurrentWhole(menu, "Processing");
    await expectTransferSections(menu);
    // Transfer (6) and its Recurrent (4) are small: shown in place, not opened.
    await expect(menu.getByTestId("palette-flyout-branch")).toHaveCount(0);
    // Every row of the menu sits in a headed section.
    const body = menu.getByTestId("palette-flyout-body");
    const loose = await body.evaluate((b) =>
      Array.from(b.querySelectorAll('[data-testid="palette-item"], [data-testid="palette-flyout-branch"]'))
        .filter((r) => !r.closest('[data-testid="palette-section"]')?.querySelector('[data-testid="palette-section-heading"]')).length,
    );
    expect(loose).toBe(0);
  });

  test("breadcrumb: the current level stays whole in a 260 px menu, and when squeezed", async ({ page }) => {
    await open(page, "strip");
    await page.locator('[data-testid="palette-category"][data-category="mechanisms"]').click();
    const menu = page.getByTestId("palette-compact-flyout");
    await menu.getByTestId("palette-flyout-branch").filter({ hasText: "Processing" }).click();
    await menu.evaluate((m) => { (m as HTMLElement).style.width = "260px"; });
    await expectCurrentWhole(menu, "Processing");
    // Squeezed hard: the earlier level gives way, the current one does not.
    await menu.evaluate((m) => { (m as HTMLElement).style.width = "130px"; });
    await expectCurrentWhole(menu, "Processing");
    await expect(menu.getByTestId("palette-flyout-crumb")).toHaveText("Mechanisms");
    await expect(menu.getByTestId("palette-flyout-crumb")).toHaveAttribute("data-tip", "Mechanisms");
  });

  test("open panel: the same headed sections", async ({ page }) => {
    await open(page, "open", {
      psyneuview_palette_expanded: JSON.stringify(["mechanisms", "mechanisms.processing"]),
    });
    const sidebar = page.getByTestId("palette-sidebar");
    await expectTransferSections(sidebar);
    // Transfer is no longer a folding row of its own.
    await expect(sidebar.getByRole("button", { name: /^Transfer \(\d+\)$/ })).toHaveCount(0);
    await expect(sidebar.getByRole("button", { name: /^Processing \(\d+\)$/ })).toBeVisible();
  });
});
