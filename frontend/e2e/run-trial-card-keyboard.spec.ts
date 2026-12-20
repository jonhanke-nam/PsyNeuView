/**
 * A trial card in the Run panel's Per-trial values can be jumped to from the
 * keyboard, not only by mouse (#413).
 *
 * Runs Stroop, then, by keyboard alone: Tab reaches the cards' list as one
 * tab stop (the first card's "Trial 1" button), the down arrow moves to
 * trial 3, and Enter starts stepping through trial 3 from its first step, as
 * a click does (#611: a run itself no longer starts stepping). The card is
 * then the current one (aria-current), the trace bar's step number is that
 * step, the focused card shows a focus ring, and Tab leaves
 * the list in one press while Shift+Tab comes back to trial 3. Space jumps
 * too, and Home and End go to the first and last cards.
 */
import type { Page } from "@playwright/test";
import { readOnlyTest as test, expect, closePalette, openExecution } from "./test-base";

const focused = (page: Page) => page.locator(":focus");

/** The trace bar's step number, 1-based, from its accessible name. */
async function traceStep(page: Page): Promise<number> {
  const name = await page
    .getByRole("button", { name: /^Timestep \d+ of \d+\. Press Enter/ })
    .getAttribute("aria-label");
  return Number(name!.match(/^Timestep (\d+) of/)![1]);
}

test.describe("trial cards from the keyboard (#413)", { tag: "@ci" }, () => {
  test("Tab and the arrow keys reach trial 3; Enter jumps the trace there", async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto("/");
    await page.getByTestId("open-menu").click();
    await page.getByTestId("file-menu-open").click(); // the catalogs are in File ▸ Open (#712)
    await page.getByText("Stroop").first().click();
    await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
    await closePalette(page);
    await openExecution(page);

    // Run from the keyboard.
    await page.getByTestId("execution-run").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("run-trial-card-3")).toBeVisible({ timeout: 60_000 });
    const cards = page.locator('[data-testid^="run-trial-card-"]');
    expect(await cards.count()).toBeGreaterThanOrEqual(3);
    await expect(page.getByRole("list", { name: "Trials" })).toBeVisible();

    // From "Show change from previous trial", the control just above the cards, one Tab reaches the list.
    await page.getByTestId("run-trial-deltas").focus();
    await page.keyboard.press("Tab");
    await expect(focused(page)).toHaveAccessibleName(/^Trial 1: step through it, from timestep \d+ of the run$/);
    // Only one card's button is a tab stop.
    await expect(page.locator('[data-testid="run-trial-header"][tabindex="0"]')).toHaveCount(1);

    // Arrow down twice: trial 3. Moving focus alone doesn't jump the trace
    // (#611: after a run nothing is stepping, so there is no trace bar, and
    // moving focus mustn't start stepping either).
    await expect(page.getByTestId("trace-bar")).toHaveCount(0);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    const jump3 = focused(page);
    await expect(jump3).toHaveAccessibleName(/^Trial 3: step through it, from timestep \d+ of the run$/);
    await expect(page.getByTestId("trace-bar")).toHaveCount(0);
    await expect(page.locator('[data-testid^="run-trial-card-"][aria-current="true"]')).toHaveCount(0);

    // The focused card shows a ring, drawn in a colour token's colour.
    const card3 = page.getByTestId("run-trial-card-3");
    const ring = await card3.evaluate((e) => {
      const cs = getComputedStyle(e);
      const probe = document.createElement("div");
      probe.style.color = "var(--pnv-primary)";
      document.body.appendChild(probe);
      const primary = getComputedStyle(probe).color;
      probe.remove();
      return { style: cs.outlineStyle, width: cs.outlineWidth, color: cs.outlineColor, primary };
    });
    expect(ring.style).not.toBe("none");
    expect(parseFloat(ring.width)).toBeGreaterThanOrEqual(2);
    expect(ring.color).toBe(ring.primary);

    // Enter jumps the trace to trial 3's first step.
    const target = Number((await jump3.getAttribute("aria-label"))!.match(/timestep (\d+) of the run$/)![1]);
    await page.keyboard.press("Enter");
    await expect(card3).toHaveAttribute("aria-current", "true");
    await expect(page.locator('[data-testid^="run-trial-card-"][aria-current="true"]')).toHaveCount(1);
    await expect.poll(() => traceStep(page)).toBe(target);
    await expect(jump3).toBeFocused();

    // One tab stop: Tab leaves the list, Shift+Tab comes back to trial 3.
    await page.keyboard.press("Tab");
    await expect(focused(page)).not.toHaveAttribute("data-testid", "run-trial-header");
    await page.keyboard.press("Shift+Tab");
    await expect(focused(page)).toHaveAccessibleName(/^Trial 3: /);

    // Home goes to the first card; Space jumps there too. End goes to the last.
    await page.keyboard.press("Home");
    await expect(focused(page)).toHaveAccessibleName(/^Trial 1: /);
    await page.keyboard.press("Space");
    await expect(page.getByTestId("run-trial-card-1")).toHaveAttribute("aria-current", "true");
    await page.keyboard.press("End");
    const last = await cards.count();
    await expect(focused(page)).toHaveAccessibleName(new RegExp(`^Trial ${last}: `));

    // A mouse click still jumps, and shows no keyboard ring.
    await page.getByTestId("run-trial-card-2").click({ position: { x: 5, y: 5 } });
    await expect(page.getByTestId("run-trial-card-2")).toHaveAttribute("aria-current", "true");
    await page.getByTestId("run-trial-card-3").locator('[data-testid="run-trial-header"]').click();
    await expect(card3).toHaveAttribute("aria-current", "true");
    await expect(card3).toHaveCSS("outline-style", "none");
  });
});
