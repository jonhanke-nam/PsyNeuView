/**
 * The graph canvas's overlays, option A of the #609 review.
 *
 * Steps Stroop and checks:
 *  - the Run Timestep bar's words: "Run Timestep", "Timestep N of M",
 *    "⏮ Trial" / "Trial ⏭", "Trial N of M · timestep N of M in this trial",
 *    "▶ Play" and "1× speed", on one row, with no run | trial switch;
 *  - the value pill reads in plain words (no braces), and its tooltip says
 *    "Value at this timestep", not NODE_EXECUTION;
 *  - zoomed out, the run badges keep their size on screen (B1);
 *  - zoomed in past the graph, the Fit button carries the off-screen dot,
 *    and Fit takes it away;
 *  - the Legend is there on Stroop and explains the colours and marks (B6);
 *  - "Stop stepping", a full-size target (B2), ends stepping; the run badges stay (#611).
 *
 * Set CANVAS_609_SHOTS to a folder to also save screenshots.
 */
import path from "path";
import type { Page } from "@playwright/test";
import { readOnlyTest as test, expect, closePalette, fitGraph, openExecution } from "./test-base";

const SHOTS = process.env.CANVAS_609_SHOTS;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name) });
}

/** Every run badge's height on screen, by test id. */
async function badgeHeights(page: Page): Promise<Record<string, number>> {
  return page.locator('[data-testid^="run-badge-"]').evaluateAll((els) =>
    Object.fromEntries(els.map((el) => [el.getAttribute("data-testid")!, el.getBoundingClientRect().height])),
  );
}

async function zoom(page: Page): Promise<number> {
  const transform = await page.locator(".react-flow__viewport").evaluate((el) => (el as HTMLElement).style.transform);
  const m = /scale\(([\d.]+)\)/.exec(transform);
  return m ? Number(m[1]) : NaN;
}

test.describe("graph canvas overlays (#609)", { tag: "@ci" }, () => {
  test("step Stroop: the bar's words, the pill, badges that keep their size, the Fit dot, the Legend, Stop stepping", async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto("/");
    await page.getByTestId("open-menu").click();
    await page.getByTestId("file-menu-open").click(); // the catalogs are in File ▸ Open (#712)
    await page.getByText("Stroop — Basic").first().click();
    await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
    await closePalette(page);
    await fitGraph(page);

    // The Legend is there on plain Stroop, folded, and explains the marks (B6).
    const legendButton = page.getByTestId("gsc-legend-show");
    await expect(legendButton).toBeVisible();
    await legendButton.click();
    await expect(page.getByTestId("legend-marks")).toContainText("Colors and marks");
    await expect(page.getByTestId("legend-role-input")).toContainText("input");
    await expect(page.getByTestId("legend-role-output")).toContainText("output");
    await expect(page.getByTestId("legend-run-badge")).toContainText("1/5");
    await expect(page.getByTestId("legend-step-ring")).toContainText("running at this timestep");
    await expect(page.getByTestId("legend-value-pill")).toContainText("its value at this timestep");
    await page.getByTestId("gsc-legend-hide").click();
    await expect(legendButton).toBeVisible();

    // The canvas lock says what it locks, in our words (not "Toggle Interactivity").
    await expect(page.locator(".react-flow__controls-interactive")).toHaveAttribute("aria-label", /^Lock the layout/);

    await openExecution(page);
    await page.getByTestId("execution-run").click();
    await expect(page.getByTestId("run-trial-card-1")).toBeVisible({ timeout: 60_000 });
    // A run shows its finished results; Step through starts stepping (#611).
    await page.getByTestId("run-step-through").click();

    // The bar, in plain words.
    const bar = page.getByTestId("trace-bar");
    await expect(bar).toBeVisible();
    await expect(page.getByTestId("trace-bar-label")).toHaveText("Run Timestep");
    await expect(bar).not.toContainText("TRACE");
    await page.getByTestId("trace-next-step").click();
    await page.getByTestId("trace-next-step").click();
    await expect(page.getByTestId("trace-step-counter")).toHaveText(/^Timestep 3 of \d+$/);
    await expect(page.getByTestId("trace-trial-position")).toHaveText(/^Trial 1 of \d+ · timestep 3 of \d+ in this trial$/);
    await expect(page.getByTestId("trace-prev-trial")).toHaveText("⏮ Trial");
    await expect(page.getByTestId("trace-next-trial")).toHaveText("Trial ⏭");
    await expect(page.getByTestId("trace-autoplay")).toHaveText("▶ Play");
    await expect(page.getByTestId("trace-autoplay-speed").locator("option:checked")).toHaveText("1× speed");
    // No run | trial switch, and no code type on the counter.
    await expect(bar.getByRole("button", { name: /^(run|trial)$/ })).toHaveCount(0);
    const counterFont = await page.getByTestId("trace-step-counter").evaluate((el) => getComputedStyle(el).fontFamily);
    expect(counterFont).not.toMatch(/mono|Menlo|Courier/i);
    // One row: every control's middle on one line, and nothing wrapped inside one.
    const middles = await bar.evaluate((el) =>
      [...el.children]
        .map((c) => c.getBoundingClientRect())
        .filter((r) => r.width > 0)
        .map((r) => r.top + r.height / 2),
    );
    expect(Math.max(...middles) - Math.min(...middles), "the bar is one row").toBeLessThan(4);
    const trialBox = (await page.getByTestId("trace-trial-position").boundingBox())!;
    expect(trialBox.height, "the trial count doesn't wrap (B3)").toBeLessThan(24);
    const stop = page.getByTestId("trace-stop");
    await expect(stop).toHaveText("Stop stepping");
    const stopBox = (await stop.boundingBox())!;
    expect(stopBox.height, "Stop stepping is at least 24 px tall (B2)").toBeGreaterThanOrEqual(24);
    expect(stopBox.width).toBeGreaterThanOrEqual(24);
    await shot(page, "01-bar-and-pill.png");

    // The value pill: plain words, and a tooltip without internal names (B4).
    const pillValue = page.locator('[data-testid^="value-pill-value-"]').first();
    await expect(pillValue).toBeVisible();
    await expect(pillValue).not.toHaveText(/[{}:]/);
    const pill = page.locator('[data-testid^="value-pill-"]:not([data-testid^="value-pill-value-"]):not([data-testid^="value-pill-label"])').first();
    await pill.hover();
    const tip = page.locator('[data-testid^="value-pill-tooltip-"]');
    await expect(tip).toContainText("Value at this timestep");
    await expect(tip).not.toContainText("NODE_EXECUTION");
    await page.mouse.move(5, 5);

    // Zoomed out, the badges keep their size on screen (B1).
    const before = await badgeHeights(page);
    expect(Object.keys(before).length).toBeGreaterThan(0);
    const z0 = await zoom(page);
    const zoomOut = page.locator(".react-flow__controls-zoomout");
    for (let i = 0; i < 3 && !(await zoomOut.isDisabled()); i++) await zoomOut.click();
    await expect.poll(() => zoom(page)).toBeLessThan(z0 * 0.8);
    await expect
      .poll(async () => {
        const after = await badgeHeights(page);
        return Object.entries(before).every(([id, h]) => Math.abs((after[id] ?? 0) - h) < 1.5);
      }, { message: "each badge is as tall on screen as before the zoom" })
      .toBe(true);
    for (const h of Object.values(await badgeHeights(page))) expect(h, "readable: 11 px text").toBeGreaterThanOrEqual(14);
    await shot(page, "02-zoomed-out-badges.png");

    // Zoomed in past the graph, the Fit button carries the dot; Fit takes it away.
    const fit = page.locator(".pnv-controls-fit");
    const zoomIn = page.locator(".react-flow__controls-zoomin");
    await expect(page.getByTestId("offscreen-nodes-indicator")).toHaveCount(0);
    for (let i = 0; i < 12 && !(await zoomIn.isDisabled()); i++) await zoomIn.click();
    await expect(page.getByTestId("offscreen-nodes-indicator")).toBeVisible();
    await expect(fit).toHaveAttribute("data-tip", /^\d+ nodes? (are|is) off screen\. Fit to see them all/);
    await shot(page, "03-fit-dot.png");
    await fit.click();
    await expect(page.getByTestId("offscreen-nodes-indicator")).toHaveCount(0);

    // Stop stepping ends it: the bar and the pill go; the run's badges stay (#611).
    await stop.click();
    await expect(bar).toHaveCount(0);
    await expect(page.locator('[data-testid^="run-badge-"]').first()).toBeVisible();
    await expect(page.locator('[data-testid^="value-pill-"]')).toHaveCount(0);
  });
});
