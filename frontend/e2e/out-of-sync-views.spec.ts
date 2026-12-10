/**
 * Nothing left out of sync, the remaining views (#674): Learn results and the
 * loss chart, and show_graph pictures. Each edge of the dependency map
 * (`docs/design/dependencies.md`): change the input, the view is marked out
 * of date (or recomputed), and Undo makes it current again.
 *
 * The views the map says are recomputed on every rebuild have their own
 * specs: Recent runs' "matches the open file" (`run-followups.spec.ts`),
 * element names and labels (`element-names-survive-label-edit.spec.ts`,
 * `results-pnl-labels.spec.ts`), validation and diagnostics
 * (`diagnostics-load-messages.spec.ts`).
 *
 * `PNV_674_SHOTS=<dir>` also saves screenshots for review.
 */
import { mutatingTest as test, expect, closePalette } from "./test-base";
import type { Page } from "@playwright/test";
import path from "path";

const SHOTS = process.env.PNV_674_SHOTS;

test.use({ viewport: { width: 1600, height: 1000 } });

async function open(page: Page, title: string) {
  await page.goto("/");
  await closePalette(page);
  await page.getByTestId("open-menu").click();
  // The catalogs are in File ▸ Open (#712).
  await page.getByTestId("file-menu-open").click();
  await page.getByRole("button", { name: title, exact: true }).click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
}

/** Replace the whole code with `text`, as typing would. */
async function setCode(page: Page, text: string) {
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
}

test.describe("Nothing left out of sync: Learn and show_graph (#674)", { tag: "@ci" }, () => {
  test("Learn results: a settings change or an edit marks them out of date; back makes them current", async ({ page }) => {
    test.setTimeout(240_000);
    await open(page, "Autodiff Feedforward");
    await page.getByTestId("tab-learn").click();
    const start = page.getByRole("button", { name: /Start Learning/i });
    await expect(start).toBeVisible({ timeout: 10_000 });
    await start.click();
    await expect(page.getByText(/Training complete/i)).toBeVisible({ timeout: 120_000 });
    const body = page.getByTestId("learn-results-body");
    const note = page.getByTestId("learn-out-of-date");
    await expect(body).toHaveAttribute("data-stale", "false");
    await expect(note).toHaveCount(0);

    // The learning settings: epochs.
    const epochs = page.getByTestId("learn-epochs");
    const was = await epochs.inputValue();
    await epochs.fill(String(Number(was) + 5));
    await expect(note).toContainText("Out of date: the learning settings changed since this training.");
    await expect(note.getByRole("button", { name: "Learn again" })).toBeVisible();
    await expect(body).toHaveAttribute("data-stale", "true");
    // The loss chart stays, dimmed.
    await expect(page.getByTestId("learn-metric-chart")).toBeVisible();
    if (SHOTS) await page.getByTestId("learn-out-of-date").locator("..").screenshot({ path: path.join(SHOTS, "06-learn-out-of-date.png") });
    await epochs.fill(was);
    await expect(note).toHaveCount(0);
    await expect(body).toHaveAttribute("data-stale", "false");

    // The code: an edit, then Undo.
    const source = await page.evaluate(() => (window as any).__pnvUndoTest.source() as string);
    await setCode(page, `${source}\n# an edit\n`);
    await expect(note).toContainText("Out of date: the model changed since this training.", { timeout: 10_000 });
    await page.keyboard.press("ControlOrMeta+z");
    await expect(note).toHaveCount(0, { timeout: 10_000 });
  });

  test("show_graph picture: an edit redraws it; Undo redraws it back", async ({ page }) => {
    test.setTimeout(400_000);
    await open(page, "Stroop — Basic");
    const drawn = () =>
      page.waitForResponse(
        (r) => r.url().includes("/api/model/show-graph") && !(r.request().postData() || "").includes('"format":"dot"'),
        // show_graph can take a while on a busy runner.
        { timeout: 150_000 },
      );
    let next = drawn();
    await page.getByTestId("tab-show_graph").click();
    await next;
    const viewport = page.getByTestId("show-graph-viewport");
    await expect(viewport).toHaveAttribute("data-stale", "false");

    // An edit that keeps every box (a parameter): the picture is redrawn,
    // not left showing the old model.
    const source = await page.evaluate(() => (window as any).__pnvUndoTest.source() as string);
    expect(source).toContain("gain=1.1");
    next = drawn();
    await setCode(page, source.replace("gain=1.1", "gain=1.7"));
    await next;
    await expect(viewport).toHaveAttribute("data-stale", "false", { timeout: 10_000 });
    await expect(page.getByTestId("show-graph-out-of-date")).toHaveCount(0);

    next = drawn();
    await page.keyboard.press("ControlOrMeta+z");
    await next;
    await expect(viewport).toHaveAttribute("data-stale", "false", { timeout: 10_000 });
  });

  test("show_graph picture: an edit while the tab is hidden marks it, and opening redraws it", async ({ page }) => {
    test.setTimeout(400_000);
    await open(page, "Stroop — Basic");
    const drawn = () =>
      page.waitForResponse(
        (r) => r.url().includes("/api/model/show-graph") && !(r.request().postData() || "").includes('"format":"dot"'),
        // show_graph can take a while on a busy runner.
        { timeout: 150_000 },
      );
    let next = drawn();
    await page.getByTestId("tab-show_graph").click();
    await next;
    await page.getByTestId("tab-run").click();

    const source = await page.evaluate(() => (window as any).__pnvUndoTest.source() as string);
    await setCode(page, source.replace("gain=1.1", "gain=1.7"));
    // Wait for the rebuild (the graph store gets the new code).
    await expect
      .poll(() => page.evaluate(() => (window as any).__pnvStalenessTest.state().source as string))
      .toContain("gain=1.7");
    // Hold the redraw, to see the marked picture before it lands.
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route("**/api/model/show-graph", async (route) => {
      await held;
      await route.continue();
    });
    next = drawn();
    await page.getByTestId("tab-show_graph").click();
    const note = page.getByTestId("show-graph-out-of-date");
    await expect(note).toContainText("Out of date: the model changed since this picture.", { timeout: 15_000 });
    await expect(page.getByTestId("show-graph-viewport")).toHaveAttribute("data-stale", "true");
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "07-show-graph-out-of-date.png") });
    release();
    await next;
    await expect(note).toHaveCount(0, { timeout: 10_000 });
  });
});
