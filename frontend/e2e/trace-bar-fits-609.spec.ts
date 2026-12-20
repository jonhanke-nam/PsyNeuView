/**
 * The Run Timestep bar stays one row when it has little room (#609).
 *
 * In a 1280 × 800 window with the code editor open the bar gets about 960 px.
 * With the Mac's fonts its full words need about 1050; with Linux CI's they
 * just fit. So the test widens the code editor until the bar is 40 px short
 * of its full words, whatever the fonts: there the trial text shortens from
 * "Trial 1 of 5 · timestep 3 of 4 in this trial" to "Trial 1 of 5 · timestep
 * 3 of 4", with the full words in its tooltip, and the bar stays one row.
 * Given the room back, the full words return. In a 1600 px window the full
 * words show.
 *
 * Set TRACE_FIT_SHOTS to a folder to also save screenshots.
 */
import path from "path";
import type { Locator, Page } from "@playwright/test";
import { readOnlyTest as test, expect, closePalette, openExecution } from "./test-base";

const SHOTS = process.env.TRACE_FIT_SHOTS;

/** The spread of the bar's controls' middles: under a few px means one row. */
async function rowSpread(bar: Locator): Promise<number> {
  const middles = await bar.evaluate((el) =>
    [...el.children]
      .map((c) => c.getBoundingClientRect())
      .filter((r) => r.width > 0)
      .map((r) => r.top + r.height / 2),
  );
  return Math.max(...middles) - Math.min(...middles);
}

/** The width one row of the bar needs: its controls, gaps and padding (the spacer counts only its gaps). */
async function rowNeeds(bar: Locator): Promise<number> {
  return bar.evaluate((el) => {
    const cs = getComputedStyle(el);
    const items = [...el.children].filter((c) => getComputedStyle(c).position !== "absolute");
    let w = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.columnGap) * (items.length - 1);
    for (const c of items) if (!c.hasAttribute("data-bar-spacer")) w += c.getBoundingClientRect().width;
    return w;
  });
}

async function barWidth(bar: Locator): Promise<number> {
  return bar.evaluate((el) => el.clientWidth);
}

/** Drag the code editor's edge by dx. */
async function dragCodeEdge(page: Page, dx: number) {
  const line = page.getByTestId("code-pane-handle").getByRole("separator", { name: "Resize the code editor" });
  const box = (await line.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 5; i++) await page.mouse.move(x + (dx * i) / 5, y);
  await page.mouse.up();
}

async function stepStroop(page: Page) {
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("file-menu-open").click(); // the catalogs are in File ▸ Open (#712)
  await page.getByText("Stroop — Basic").first().click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  await closePalette(page);
  // The code editor is open beside the graph.
  await expect(page.getByTestId("code-pane-toggle")).toHaveAttribute("aria-expanded", "true");
  await openExecution(page);
  await page.getByTestId("execution-run").click();
  await expect(page.getByTestId("run-trial-card-1")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("trace-next-step").click();
  await page.getByTestId("trace-next-step").click();
  await expect(page.getByTestId("trace-step-counter")).toHaveText(/^Timestep 3 of \d+$/);
}

test.describe("the Run Timestep bar fits one row (#609)", { tag: "@ci" }, () => {
  test("at 1280 × 800 with the code editor open: short trial text when the full words don't fit, full words in its tooltip, one row", async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    await stepStroop(page);

    const bar = page.getByTestId("trace-bar");
    const position = page.getByTestId("trace-trial-position");
    const full = /^Trial 1 of \d+ · timestep 3 of \d+ in this trial$/;
    const short = /^Trial 1 of \d+ · timestep 3 of \d+$/;
    const roomy = await barWidth(bar);

    if ((await position.getAttribute("data-full")) === "true") {
      // The full words fit (Linux CI's fonts): one row, no tooltip. Widen the
      // code editor until the bar is 40 px short of them.
      expect(await rowSpread(bar), "the bar is one row").toBeLessThan(4);
      const needed = await rowNeeds(bar);
      await dragCodeEdge(page, roomy - (needed - 40));
      await expect.poll(() => barWidth(bar)).toBeLessThan(needed - 30);
    }

    await expect(position).toHaveText(short);
    await expect(position).toHaveAttribute("data-full", "false");
    await expect(position).toHaveAttribute("data-tip", full);
    const widths = await bar.evaluate((el) =>
      `bar ${el.clientWidth}: ` + [...el.children].map((c) => Math.round(c.getBoundingClientRect().width)).join(" + "),
    );
    expect(await rowSpread(bar), `the bar is one row (${widths})`).toBeLessThan(4);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "01-short.png") });

    // Stepping on keeps it short and one row: no flicker back to the full words.
    await page.getByTestId("trace-next-step").click();
    await expect(page.getByTestId("trace-step-counter")).toHaveText(/^Timestep 4 of \d+$/);
    await expect(position).toHaveAttribute("data-full", "false");
    expect(await rowSpread(bar), "still one row").toBeLessThan(4);
    await page.getByTestId("trace-prev-step").click();
    await expect(page.getByTestId("trace-step-counter")).toHaveText(/^Timestep 3 of \d+$/);

    // Given the room back (when there was room for them), the full words return.
    const shortNeeds = await rowNeeds(bar);
    const suffix = await page.evaluate(() => {
      const c = document.createElement("canvas").getContext("2d")!;
      c.font = getComputedStyle(document.querySelector("[data-testid='trace-trial-position']")!).font;
      return c.measureText(" in this trial").width;
    });
    if (roomy >= shortNeeds + suffix + 24 + 4) {
      await dragCodeEdge(page, (await barWidth(bar)) - roomy);
      await expect(position).toHaveText(full);
      await expect(position).toHaveAttribute("data-full", "true");
      await expect(position).not.toHaveAttribute("data-tip", /.+/);
      expect(await rowSpread(bar), "one row with the full words").toBeLessThan(4);
    }
  });

  test("at 1600 px the full words show", async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await stepStroop(page);

    const position = page.getByTestId("trace-trial-position");
    await expect(position).toHaveText(/^Trial 1 of \d+ · timestep 3 of \d+ in this trial$/);
    await expect(position).toHaveAttribute("data-full", "true");
    await expect(position).not.toHaveAttribute("data-tip", /.+/);
    expect(await rowSpread(page.getByTestId("trace-bar")), "the bar is one row").toBeLessThan(4);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "02-1600-full.png") });
  });
});
