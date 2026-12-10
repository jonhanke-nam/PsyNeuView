/**
 * Tutorial capture + verification — "Viewing options & the Nested (all compositions) view" (#688).
 *
 * Loads EGO (a nested model: the EM composition contains many inner nodes) and
 * picks the **Nested (all compositions)** view, which inlines every nested
 * composition into one graph (#216/#230). Verifies that graph
 * exposes the inner nodes that were hidden inside EM while nested.
 *
 * Read-only.
 */
import { readOnlyTest as test, expect, canvasNode } from "../test-base";
import { docsShot } from "../docsShots";

const shot = docsShot("tutorials/assets/viewing");

test.use({ viewport: { width: 1600, height: 1000 } });

test.describe("Tutorial: Viewing options & the Nested (all compositions) view", () => {
  test("Nested (all compositions) inlines a nested composition into one graph", async ({ page }) => {
    // #810 looked like a test-timing flake — #818/#821 responded by raising the
    // expect() waits and slowing the test. The real cause was a BACKEND subprocess
    // deadlock (undrained sandbox-worker stderr) that made EGO's introspection
    // intermittently hang and 500, so the model never rendered — fixed in
    // app/services/sandbox.py. Keep a modest test budget above the 30s default as
    // defensive headroom (this test loads a real, heavy-ish model).
    test.setTimeout(90_000);

    await page.goto("/");
    await page.getByTestId("open-menu").click();
    await page.getByTestId("file-menu-open").click(); // the catalogs are in File ▸ Open (#712)
    // The Library's EGO has the same name (#422); the Reference Models entry comes first.
    await page.getByText("EGO — Giallanza et al. 2024 (Study 2)").first().click();
    // It opens in the view the menu shows, flattened by default (#428), so
    // show it nested first: EGO, the top composition, with EM folded (#395).
    const viewSelect = page
      .locator("select")
      .filter({ has: page.locator("option", { hasText: "Nested (all compositions)" }) })
      .first();
    await expect(viewSelect).toHaveValue("__flat__", { timeout: 45000 });
    await expect(canvasNode(page, "STATE [RETRIEVED]").first()).toBeVisible({ timeout: 45000 });
    const nested = await viewSelect.locator("option").filter({ hasText: /^EGO$/ }).first().getAttribute("value");
    await viewSelect.selectOption(nested!);
    await expect(canvasNode(page, "EM").first()).toBeVisible({ timeout: 45000 });
    await page.waitForTimeout(800);

    const nestedCount = await page.locator(".react-flow__node").count();
    // While nested, EM's inner nodes (e.g. STATE [RETRIEVED]) are hidden inside it.
    await expect(canvasNode(page, "STATE [RETRIEVED]")).toHaveCount(0);
    await page.screenshot({ path: shot("01-nested.png") });

    // Nested (all compositions) via the view selector (#717): the composition dropdown gained a
    // "Nested (all compositions)" option (value __flat__).
    await viewSelect.selectOption("__flat__");

    // Flattened: EM's internals are now top-level nodes. Wait for the flatten to
    // take effect (node count grows past the nested count) before asserting a
    // specific inlined node — more robust than a fixed timeout.
    await expect
      .poll(() => page.locator(".react-flow__node").count(), { timeout: 30000 })
      .toBeGreaterThan(nestedCount);
    await expect(canvasNode(page, "STATE [RETRIEVED]").first()).toBeVisible({ timeout: 30000 });
    // With every composition inlined the graph is far bigger, and the view keeps
    // its zoom, so most of it starts off-screen. Fit it before the picture
    // (#394), and check nothing is left out.
    await page.locator(".react-flow__controls-fitview").click();
    await expect(page.getByTestId("offscreen-nodes-indicator")).toHaveCount(0, { timeout: 10000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: shot("02-flat.png") });
  });
});
