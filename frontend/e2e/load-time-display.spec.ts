import { readOnlyTest as test, expect } from "./test-base";

// #874: model load time is surfaced in the UI. Since #605 it is in the
// status bar's unfolded footer ("Loaded in 0.8 s · PsyNeuLink … · … import").
test("surfaces model load time in the Model Diagnostics bar", { tag: "@ci" }, async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("app-toolbar")).toBeVisible({ timeout: 30000 });

  await page.getByTestId("open-menu").click();
  await page.getByTestId("file-menu-open").click(); // the catalogs are in File ▸ Open (#712)
  await page
    .getByText("Conflict Monitoring — Stroop (Botvinick et al. 2001)", { exact: true })
    .first()
    .click();

  // Graph paints.
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60000 });

  // #605 decision 2: the load time is in the unfolded view's grey footer
  // only, not on the folded bar.
  const toggle = page.getByTestId("diagnostics-toggle");
  await expect(toggle).toBeVisible();
  await expect(toggle).not.toContainText(/loaded in/i);
  await toggle.click();
  const footer = page.getByTestId("diagnostics-footer");
  await expect(footer).toContainText(/Loaded in \d+(\.\d)? s/, { timeout: 10000 });
  await expect(footer).toContainText(/PsyNeuLink \d/);
  // The breakdown is for developers (#605).
  await expect(footer.getByRole("button", { name: /breakdown/i })).toHaveCount(0);
});
