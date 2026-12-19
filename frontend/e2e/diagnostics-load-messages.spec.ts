import { readOnlyTest as test, expect } from "./test-base";

// #879: load-time messages (version mismatch, module-level-driver notices) are
// surfaced persistently in the Model Diagnostics bar for EVERY load path —
// including reference models, which previously dropped them silently — instead
// of flashing as 2s toasts that can't be reviewed.
//
// The Stroop reference model declares `# PsyNeuLink: 0.18.0.0`, so against the
// current build it produces a version-mismatch warning.
test("surfaces a reference model's version-mismatch warning in the Diagnostics bar", { tag: "@ci" }, async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("app-toolbar")).toBeVisible({ timeout: 30000 });

  await page.getByTestId("open-menu").click();
  await page.getByTestId("file-menu-open").click(); // the catalogs are in File ▸ Open (#712)
  await page.getByText("Stroop — Basic", { exact: true }).first().click();

  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60000 });

  // The warning lives in the (persistent) Diagnostics bar — expand it and read.
  // #109: no "click to expand" line; the toggle's tooltip says it (only the
  // toggle's, #605 B1), and the bar shows the count as a yellow ⚠ 1.
  const bar = page.locator(".diagnostics-collapsed-bar");
  const toggle = page.getByTestId("diagnostics-toggle");
  await expect(toggle).toHaveAttribute("data-tip", /click to unfold/i);
  await expect(bar).toHaveAttribute("data-tone", "attention");
  await expect(page.getByTestId("diagnostics-warning-count")).toHaveText(/^⚠ \d+$/);
  await toggle.click({ position: { x: 20, y: 6 } });
  await expect(page.getByText(/written for PsyNeuLink 0\.18/i)).toBeVisible({ timeout: 5000 });
});
