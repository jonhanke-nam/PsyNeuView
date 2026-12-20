/**
 * The Run Timestep bar's Play button says what it does (#338, #609).
 *
 * It used to show only "⏵⏵", which read like fast-forward, then "Auto-play".
 * It now reads "▶ Play", "⏸ Pause" while playing, and Play again once paused;
 * the speed select beside it is labelled Play speed and reads "1× speed";
 * and the bar stays on one row at the default window width, with the button
 * as tall as the step buttons.
 *
 * Set TRACE_AUTOPLAY_SHOTS to a folder to also save screenshots.
 */
import path from "path";
import { mutatingTest as test, expect, openExecution } from "./test-base";

const SHOTS = process.env.TRACE_AUTOPLAY_SHOTS;

test.describe("the Run Timestep bar's Play button (#338, #609)", { tag: "@ci" }, () => {
  test("reads Play, then Pause while playing, then Play again", async ({ page }) => {
    test.setTimeout(120_000);
    // #609: the bar's words in full ("Trial 1 of 6 · timestep 1 of 1 in this
    // trial", "Stop stepping") need about 1050 px, more than a 1280 px window
    // with the code pane open gives it; there the trial text drops "in this
    // trial" (into its tooltip), so the bar stays one row.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");

    await page.getByTestId("open-menu").click();
    // The catalogs are in File ▸ Open (#712).
    await page.getByTestId("file-menu-open").click();
    await page.getByRole("button", { name: "Hopfield Network", exact: true }).click();
    await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 30_000 });
    await openExecution(page);
    await page.getByTestId("execution-run").click();
    await expect(page.getByTestId("run-panel").getByText(/^Trial 6$/)).toBeVisible({ timeout: 60_000 });
    // A run shows its finished results; Step through brings in the trace bar (#611).
    await page.getByTestId("run-step-through").click();

    const play = page.getByTestId("trace-autoplay");
    const next = page.getByTestId("trace-next-step");
    await expect(play).toBeVisible({ timeout: 15_000 });
    await expect(play).toHaveText("▶ Play");
    await expect(play).toHaveAttribute("data-tip", "Step through the run by itself, at the speed beside it.");
    const speed = page.getByTestId("trace-autoplay-speed");
    await expect(speed, "the speed select is labelled Play speed").toHaveAccessibleName(/^Play speed/);
    await expect(speed.locator("option:checked")).toHaveText("1× speed");

    // One row at 1280 px (the code pane open beside the graph),
    // and the button as tall as the step buttons.
    const bar = next.locator("..");
    const barBox = (await bar.boundingBox())!;
    const playBox = (await play.boundingBox())!;
    const nextBox = (await next.boundingBox())!;
    expect(barBox.height, "the bar does not wrap").toBeLessThan(nextBox.height * 1.8);
    expect(Math.abs(playBox.y + playBox.height / 2 - (nextBox.y + nextBox.height / 2)), "same row").toBeLessThan(2);
    expect(playBox.height, "no taller than the step buttons").toBeLessThanOrEqual(nextBox.height + 0.5);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "01-auto-play.png") });

    // Slowest speed, so it is still playing when checked.
    await page.getByTestId("trace-autoplay-speed").selectOption("0.25");
    await play.click();
    await expect(play).toHaveText("⏸ Pause");
    // The label carries the state; no aria-pressed to contradict it.
    await expect(play).not.toHaveAttribute("aria-pressed");
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "02-pause-while-playing.png") });

    await play.click();
    await expect(play).toHaveText("▶ Play");
    await expect(play).not.toHaveAttribute("aria-pressed");
  });
});
