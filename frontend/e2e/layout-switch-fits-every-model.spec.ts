/**
 * Every bundled reference model stays wholly in view through the Layout
 * switches (#895): Auto/Custom both ways and Reset Custom Layout, each time.
 * `layout-switch-fits-view.spec.ts` (@ci) holds the fix on the horse race;
 * this one goes over every model in backend/reference_models, one test each.
 * Not in CI: slow: every reference model, four layout changes each (several minutes); release.sh runs it before each release candidate (`@release`: `gh workflow run e2e.yml --ref devel -f mode=release`).
 */
import { mutatingTest as test, expect, closePalette, answeringOk } from "./test-base";
import type { Page } from "@playwright/test";
import { copyFileSync, mkdtempSync, readdirSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REFERENCE = path.resolve(__dirname, "..", "..", "backend", "reference_models");
const MODELS = readdirSync(REFERENCE)
  .filter((f) => f.endsWith(".py"))
  .map((f) => f.slice(0, -3))
  .sort();

/** A copy of the model with its layout and other files beside it: Reset writes the layout. */
function copyOf(name: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), "layout-fit-every-"));
  for (const f of readdirSync(REFERENCE)) {
    if (f === `${name}.py` || f.startsWith(`${name}.`)) copyFileSync(path.join(REFERENCE, f), path.join(dir, f));
  }
  return path.join(dir, `${name}.py`);
}

const canvas = (page: Page) => page.getByTestId("graph-canvas");
const mode = (page: Page) => page.getByTestId("layout-switch");
const rebuilt = (page: Page) =>
  page.waitForResponse((r) => /\/api\/model\/(load|preview)\b/.test(r.url()), { timeout: 60_000 });

/** The nodes not wholly inside the canvas, by name, and how many there are. */
function outOfView(page: Page): Promise<{ out: string[]; total: number }> {
  return page.evaluate(() => {
    const pane = document.querySelector('[data-testid="graph-canvas"] .react-flow')!.getBoundingClientRect();
    const nodes = Array.from(document.querySelectorAll('[data-testid="graph-canvas"] .react-flow__node'));
    const out = nodes
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return !(r.left >= pane.left - 1 && r.right <= pane.right + 1 && r.top >= pane.top - 1 && r.bottom <= pane.bottom + 1);
      })
      .map((el) => el.getAttribute("data-id") ?? "?");
    return { out, total: nodes.length };
  });
}

/** Every node in view and no off-screen badge, and still so once late layouts have landed. */
async function expectWholeModelInView(page: Page, model: string, when: string) {
  const whole = async () => {
    const v = await outOfView(page);
    return v.total > 0 ? v.out : ["(no nodes drawn)"];
  };
  await expect.poll(whole, { message: `${model}, ${when}: nodes out of view`, timeout: 20_000 }).toEqual([]);
  // A show_graph layout can land after the switch (#501): it fits too.
  await page.waitForTimeout(2500);
  expect(await whole(), `${model}, ${when}: nodes out of view once settled`).toEqual([]);
  await expect(page.getByTestId("offscreen-nodes-indicator"), `${model}, ${when}: no off-screen badge`).toHaveCount(0);
}

/** Press a half of the layout switch (#607), wait for its rebuild, and check the view. */
async function switchLayout(page: Page, model: string, to: "Auto" | "Custom") {
  const done = rebuilt(page);
  await page.getByTestId(to === "Auto" ? "layout-switch-automatic" : "layout-switch-custom").click();
  await expect(mode(page)).toHaveAttribute("data-mode", to === "Auto" ? "auto" : "custom");
  await done;
  await expectWholeModelInView(page, model, `switched to ${to}`);
}

for (const model of MODELS) {
  test(`${model}: switching Layout and Reset Custom Layout keep the whole model in view (#895)`, { tag: "@release" }, async ({ page }) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await closePalette(page);
    await page.getByTestId("open-menu").click();
    await page.getByTestId("open-menu-open-from-path").click();
    const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
    await prompt.fill(copyOf(model));
    await prompt.press("Enter");
    await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
    await expect(canvas(page).locator(".react-flow__node").first()).toBeVisible({ timeout: 90_000 });
    await expectWholeModelInView(page, model, "opened");

    // Auto → Custom → Auto, from whichever it opens in, so both ways are tried.
    const opened = (await mode(page).getAttribute("data-mode")) === "auto" ? "Auto" : "Custom";
    if (opened === "Custom") await switchLayout(page, model, "Auto");
    await switchLayout(page, model, "Custom");
    await switchLayout(page, model, "Auto");

    // Custom ▾ ▸ Rearrange (Reset Custom Layout until #607) lays it out anew in Custom, after asking.
    await page.getByTestId("layout-custom-menu-button").click();
    await answeringOk(page, () => page.getByTestId("layout-reset").click());
    await expect(mode(page)).toHaveAttribute("data-mode", "custom");
    await expectWholeModelInView(page, model, "Rearrange");

    // And back to Auto once more.
    await switchLayout(page, model, "Auto");
  });
}
