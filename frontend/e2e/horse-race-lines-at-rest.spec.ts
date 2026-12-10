/**
 * Cohen & Huston's horse race opens with every line at rest (#587).
 *
 * Opened from the Open menu, the pointer stays where the menu item was, and
 * the graph is drawn under it. The TASK ↔ WORDS HIDDEN line sat under that
 * spot at 1440 × 900: the browser reported it entered, with no move, and it
 * opened lit in the hover blue, its bend handles showing, though nothing was
 * selected, hovered or running. A line now lights up only once the pointer
 * moves over it.
 *
 * The same picture had four line ends meeting at two points on WORDS
 * HIDDEN's right side, each pair a pixel apart: the lines to RESPONSE and the
 * lines to TASK face the same way from it. Line ends on a node now keep apart
 * (principle 3, #388/#403; utils/endAttach.ts). The nothing-hidden ratchet
 * counts this across its models and layouts; here it is checked as the model
 * opens, in each layout the horse race shows.
 */
import type { Locator, Page } from "@playwright/test";
import path from "path";
import { fileURLToPath } from "url";
import { mutatingTest as test, expect } from "./test-base";
import { readGeometry } from "./nothingHiddenRead";
import { scoreGeometry } from "../src/utils/nothingHidden";

const TITLE = "Stroop — Horse Race (Cohen & Huston 1994)";
const MODEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "backend", "reference_models", "Cohen_Huston1994_horse_race.py");
const LIT = ["--pnv-edge-hover", "--pnv-selection-border", "--pnv-cursor-highlight"];

/** Each line's stroke and width as drawn, by its id. */
function strokes(page: Page) {
  return page
    .getByTestId("graph-canvas")
    .locator(".react-flow__edge")
    .evaluateAll((gs) =>
      gs.map((g) => {
        const p = g.querySelector("path.react-flow__edge-path") as SVGPathElement | null;
        return { id: g.getAttribute("data-id") ?? "", stroke: p?.style.stroke ?? "", width: p?.style.strokeWidth ?? "" };
      }),
    );
}

/** The middle of a line, on the screen. */
function middleOf(hit: Locator) {
  return hit.evaluate((el) => {
    const p = el as SVGPathElement;
    const q = p.getPointAtLength(p.getTotalLength() / 2);
    const m = p.getScreenCTM()!;
    return { x: q.x * m.a + q.y * m.c + m.e, y: q.x * m.b + q.y * m.d + m.f };
  });
}

/** Every line in its projection's own colour and width, no bend handles showing. */
async function atRest(page: Page, when: string) {
  const lines = await strokes(page);
  expect(lines.length).toBe(15);
  const lit = lines.filter((l) => LIT.some((v) => l.stroke.includes(v)));
  expect(lit, `${when}: no line is lit up with nothing selected, hovered or running`).toEqual([]);
  for (const l of lines) expect(l.stroke, `${when}: ${l.id}`).toContain("--pnv-projection-");
  expect(new Set(lines.map((l) => l.width)).size, `${when}: every line at one width`).toBe(1);
  await expect(page.getByTestId("edge-bend-handle")).toHaveCount(0);
}

/** Wait until two reads of the lines a moment apart agree. */
async function settled(page: Page) {
  const read = () => page.locator("path.react-flow__edge-path").evaluateAll((ps) => ps.map((p) => p.getAttribute("d")).join("|"));
  let last = await read();
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(250);
    const now = await read();
    if (now === last) return;
    last = now;
  }
}

test("the horse race opens with every line at rest and no two line ends on one point", { tag: "@ci" }, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  // The catalogs are in File ▸ Open (#712).
  await page.getByTestId("file-menu-open").click();
  // The menu item is clicked where it is; the pointer stays on that spot.
  await page.getByTestId("open-menu-list").locator(`[data-catalog-label="${TITLE}"]`).click();
  await expect(page.getByTestId("model-title-label")).toHaveText(TITLE, { timeout: 60000 });
  const canvas = page.getByTestId("graph-canvas");
  await expect(canvas.locator(".react-flow__node").first()).toBeVisible({ timeout: 60000 });
  await settled(page);

  await atRest(page, "opened from the menu");
  const ends = () => readGeometry(page).then((g) => scoreGeometry(g));
  const opened = await ends();
  expect(opened.sharedEndPairs, opened.worst.join("\n")).toBe(0);

  // The pointer standing on the TASK ↔ WORDS HIDDEN line as the model is
  // drawn again: opened from a path, with the pointer left on the line's
  // spot over the dialog, and not moved after.
  const hit = canvas.locator('.react-flow__edge[data-id*="TASK[RESULT] to WORDS HIDDEN"] .projection-edge-hit');
  const at = await middleOf(hit);
  await page.mouse.move(5, 450);
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(MODEL);
  await page.mouse.move(at.x, at.y);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/model/load") && r.ok(), { timeout: 60000 }),
    prompt.press("Enter"),
  ]);
  await expect(prompt).toBeHidden();
  await settled(page);
  await atRest(page, "drawn under a pointer standing still");

  // A real hover still lights a line, and leaving puts it back.
  await page.mouse.move(at.x - 3, at.y - 3);
  await page.mouse.move(at.x, at.y, { steps: 3 });
  await expect.poll(async () => (await strokes(page)).filter((l) => l.stroke.includes("--pnv-edge-hover")).length).toBe(1);
  await page.mouse.move(5, 450, { steps: 3 });
  await expect.poll(async () => (await strokes(page)).filter((l) => l.stroke.includes("--pnv-edge-hover")).length).toBe(0);

  // In the other layouts it shows, too.
  const layout = page.locator("select").filter({ has: page.locator("option", { hasText: "Like show_graph" }) }).first();
  const custom = page.getByRole("button", { name: /^Layout: Custom$/ });
  if (await custom.isVisible().catch(() => false)) await custom.click();
  for (const style of ["layered", "showgraph"]) {
    await layout.selectOption(style);
    await settled(page);
    const s = await ends();
    expect(s.sharedEndPairs, `${style}: ${s.worst.join("\n")}`).toBe(0);
  }
});
