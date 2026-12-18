/**
 * A reference model's older saved layout is pointed out, and nothing changes
 * without an answer (#524).
 *
 * The working copy's layout is made stale by hand: an earlier shipped
 * reference layout (backend/reference_models/previous-layouts.json), saved
 * on Oct 6 2026. It goes by contents, not dates (#861); the date is only
 * what the strip says. Opening the model then
 * says "This model's layout was saved on Oct 6; the reference layout has
 * since been updated." Keep mine changes nothing and stops the question; Use
 * the updated layout shows the bundled layout and keeps the user's as the
 * named layout Mine-2026-10-06. While Layout is Custom, the layout-style
 * picker says it applies in Auto.
 */
import { existsSync, readFileSync, utimesSync, writeFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import type { Page } from "@playwright/test";
import { mutatingTest as test, expect } from "./test-base";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BUNDLED = path.resolve(HERE, "../../backend/reference_models");
const OCT_6 = new Date("2026-10-06T15:13:00Z");

/**
 * Make the working copy, then give it an earlier shipped layout, untouched,
 * with no record of having been given the current one.
 */
async function staleWorkingCopy(page: Page, name: string): Promise<string> {
  const resp = await page.request.post("/api/reference-models/load", { data: { name } });
  expect(resp.ok()).toBe(true);
  const working: string = (await resp.json()).file_path;
  const layoutFile = working.replace(/\.py$/, ".pnlview.json");
  const previous = JSON.parse(readFileSync(path.join(BUNDLED, "previous-layouts.json"), "utf8"))[name];
  expect(previous?.length, `${name}: an earlier shipped layout`).toBeGreaterThan(0);
  writeFileSync(layoutFile, JSON.stringify({ version: 1, ...previous[0] }, null, 2));
  forgetAnswers(working, layoutFile);
  utimesSync(layoutFile, OCT_6, OCT_6);
  return layoutFile;
}

/**
 * Opening the model first recorded that its working copy was given the
 * current reference layout (#861); forget that, as for a copy made before.
 */
function forgetAnswers(working: string, layoutFile: string) {
  const answersFile = path.join(path.dirname(path.dirname(working)), ".reference-layouts.json");
  if (!existsSync(answersFile)) return;
  const answers = JSON.parse(readFileSync(answersFile, "utf8"));
  delete answers[layoutFile];
  writeFileSync(answersFile, JSON.stringify(answers, null, 2));
}

async function openReference(page: Page, title: string) {
  if (!(await page.getByTestId("open-menu-list").isVisible())) await page.getByTestId("open-menu").click();
  await page.getByTestId("file-menu-open").click(); // the catalogs are in File ▸ Open (#712)
  await page.getByTestId("open-menu-list").locator(`[data-catalog-label="${title}"]`).click();
  await expect(page.getByTestId("model-title-label")).toHaveText(title, { timeout: 90_000 });
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 90_000 });
}

const notice = (page: Page) => page.getByTestId("layout-update-notice");

test.describe("an older saved reference layout is pointed out (#524)", { tag: "@ci" }, () => {
  test("Keep mine changes nothing and stops asking; Custom says the style applies in Auto", async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto("/");
    const layoutFile = await staleWorkingCopy(page, "Botvinick_conflict_monitoring_model");
    const before = readFileSync(layoutFile, "utf8");
    await openReference(page, "Conflict Monitoring — Stroop (Botvinick et al. 2001)");
    await expect(notice(page)).toBeVisible();
    await expect(page.getByTestId("layout-update-message")).toHaveText(
      "This model's layout was saved on Oct 6; the reference layout has since been updated.",
    );
    // Custom: the layout style says it applies in Auto.
    await expect(page.getByRole("button", { name: "Layout: Custom" })).toBeVisible();
    await expect(page.getByTestId("layout-style-applies")).toHaveText("applies in Auto");
    await expect(page.getByTestId("layout-style")).toHaveAttribute("data-applies", "in-auto");

    await page.getByTestId("layout-update-keep").click();
    await expect(notice(page)).toHaveCount(0);
    expect(readFileSync(layoutFile, "utf8")).toBe(before);
    // Not asked again on the next open.
    await openReference(page, "Stroop — Basic");
    await openReference(page, "Conflict Monitoring — Stroop (Botvinick et al. 2001)");
    await expect(page.locator(".react-flow__node").first()).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
  });

  test("Use the updated layout shows it and keeps the old one as a named layout", async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto("/");
    const name = "Cohen_Huston1994";
    const layoutFile = await staleWorkingCopy(page, name);
    await openReference(page, "Stroop — Bidirectional (Cohen & Huston 1994)");
    await expect(notice(page)).toBeVisible();
    await page.getByTestId("layout-update-use").click();
    await expect(notice(page)).toHaveCount(0);
    await expect(page.getByText(/Yours is kept as the layout "Mine-2026-10-06"/)).toBeVisible();
    const now = JSON.parse(readFileSync(layoutFile, "utf8"));
    const bundled = JSON.parse(readFileSync(path.join(BUNDLED, `${name}.pnlview.json`), "utf8"));
    expect(now.positions).toEqual(bundled.positions);
    expect(existsSync(layoutFile.replace(/\.pnlview\.json$/, ".Mine-2026-10-06.pnlview.json"))).toBe(true);
  });
});

test.describe("reference layout review shots (#524)", () => {
  test("the strip and the Custom hint, for review", async ({ page }) => {
    const dir = process.env.PNV_LAYOUT_REVIEW_DIR;
    test.skip(!dir, "review shots only: set PNV_LAYOUT_REVIEW_DIR");
    test.setTimeout(240_000);
    const out = (dir as string).replace(/^~/, process.env.HOME ?? "~");
    const prefix = process.env.PNV_LAYOUT_REVIEW_PREFIX ?? "shot";
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.addStyleTag({ content: '[data-testid="notification"] { display: none !important; }' });
    await staleWorkingCopy(page, "Botvinick_conflict_monitoring_model");
    await openReference(page, "Conflict Monitoring — Stroop (Botvinick et al. 2001)");
    await page.mouse.move(1000, 700);
    await page.screenshot({ path: `${out}/${prefix}-graph.png`, clip: { x: 0, y: 0, width: 1440, height: 560 } });
  });
});
