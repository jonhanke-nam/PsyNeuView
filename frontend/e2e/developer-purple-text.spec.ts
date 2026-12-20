/**
 * The developer purple in text (#932, #934).
 *
 * The show_graph tab's note: "Developer tab:" bold and purple; "Purple" and
 * "developer things" purple at the normal weight; the rest in the note's
 * colour. Its tooltip, dark: the same lead, bold, in the light tooltip purple
 * (--pnv-tooltip-developer), since --pnv-developer is unreadable there.
 */
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { readOnlyTest as test, expect } from "./test-base";
import { fixturePath } from "./fixtures";

type Page = import("@playwright/test").Page;

/** A colour token, as the page draws it. */
function tokenColor(page: Page, token: string): Promise<string> {
  return page.evaluate((t) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${t})`;
    document.body.appendChild(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    return c;
  }, token);
}

const look = (page: Page, sel: string) =>
  page.locator(sel).evaluate((el) => {
    const s = getComputedStyle(el);
    return { color: s.color, weight: Number(s.fontWeight) };
  });

test("the show_graph note and tooltip show the developer purple (#932, #934)", { tag: "@ci" }, async ({ page }) => {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "devpurple-934-"));
  const model = path.join(dir, "two_mech_projection.py");
  writeFileSync(model, readFileSync(fixturePath("two_mech_projection"), "utf8"));
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });

  // The harness turns the show_graph tab on for the suite.
  const tab = page.getByTestId("tab-show_graph");
  await tab.click();
  const note = page.getByTestId("show-graph-tab-note");
  await expect(note).toBeVisible();
  const purple = await tokenColor(page, "--pnv-developer");
  const lead = await look(page, '[data-testid="show-graph-tab-note"] [data-developer-text="lead"]');
  expect(lead.color).toBe(purple);
  expect(lead.weight).toBeGreaterThanOrEqual(600);
  const words = note.locator('[data-developer-text="purple"]');
  await expect(words).toHaveText(["Purple", "developer things"]);
  for (const w of await words.all()) {
    const s = await w.evaluate((el) => ({ color: getComputedStyle(el).color, weight: Number(getComputedStyle(el).fontWeight) }));
    expect(s.color).toBe(purple);
    expect(s.weight).toBeLessThan(600);
  }
  const noteColor = await note.evaluate((el) => getComputedStyle(el).color);
  expect(noteColor).not.toBe(purple);

  // The tooltip: dark, its lead bold in the light tooltip purple, the rest plain.
  await page.mouse.move(0, 0);
  await tab.hover();
  const tip = page.getByTestId("app-tooltip");
  await expect(tip).toBeVisible();
  const tipLead = await look(page, '[data-testid="app-tooltip"] [data-developer-text="lead"]');
  expect(tipLead.color).toBe(await tokenColor(page, "--pnv-tooltip-developer"));
  expect(tipLead.weight).toBeGreaterThanOrEqual(600);
  await expect(tip.locator('[data-developer-text="lead"]')).toHaveText("Developer tab:");
});
