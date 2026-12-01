/**
 * A clear gap between lines and the nodes they don't connect (#525, design
 * principle 3). Cohen & Huston's horse race, Like show_graph: show_graph's two
 * long WORDS HIDDEN → TASK courses run along the top of COLORS_INPUT at the
 * canvas's node sizes; they are bowed away, so no line comes within the gap
 * (Settings ▸ Appearance ▸ Gap between lines and other nodes, 8 by default).
 * A bigger gap in Settings moves them further, and is remembered.
 */
import { mutatingTest as test, expect } from "./test-base";
import { copyFileSync, mkdtempSync, realpathSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";
import { readGeometry } from "./nothingHiddenRead";
import { gapTo, outlineOf } from "../src/utils/clearCourses";
import { GAP_SLACK, type Geometry } from "../src/utils/nothingHidden";

type Page = import("@playwright/test").Page;

const HORSE_RACE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../backend/reference_models/Cohen_Huston1994_horse_race.py",
);

/** The least gap between any line and COLORS_INPUT's outline, over the lines that don't connect it. */
function leastGap(geo: Geometry, node = "COLORS_INPUT"): number {
  const n = geo.nodes.find((b) => b.id === node);
  if (!n) throw new Error(`${node} not drawn`);
  const o = outlineOf({ id: n.id, x: n.x0, y: n.y0, w: n.x1 - n.x0, h: n.y1 - n.y0 });
  let least = Infinity;
  for (const e of geo.edges) {
    if (e.s === node || e.t === node) continue;
    for (const p of e.pts) least = Math.min(least, gapTo(p, o, 100));
  }
  return least;
}

/** Read the canvas until two reads a moment apart agree. */
async function steady(page: Page): Promise<Geometry> {
  let last = "";
  for (let i = 0; i < 20; i++) {
    const geo = await readGeometry(page);
    const now = JSON.stringify(geo.edges.map((e) => e.pts.length + ":" + Math.round(e.pts[1]?.y ?? 0)));
    if (now === last && geo.edges.length) return geo;
    last = now;
    await page.waitForTimeout(400);
  }
  return readGeometry(page);
}

test("lines keep a clear gap from nodes they don't connect; the gap is a setting", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(3 * 60_000);
  // A copy without the saved layout, so it opens in an Auto layout.
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "gap525-"));
  const model = path.join(dir, "horse_race.py");
  copyFileSync(HORSE_RACE, model);

  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__edge").first()).toBeVisible({ timeout: 60_000 });
  const layout = page.locator("select").filter({ has: page.locator("option", { hasText: "Like show_graph" }) }).first();
  if ((await layout.inputValue()) !== "showgraph") {
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/model/show-graph") && r.request().method() === "POST", { timeout: 60_000 }),
      layout.selectOption("showgraph"),
    ]);
  }
  await expect(page.locator('.react-flow__node[data-id="COLORS_INPUT"]')).toBeVisible();

  // The default gap: 8. No line passes within it of COLORS_INPUT.
  const at8 = leastGap(await steady(page));
  expect(at8, "least gap to COLORS_INPUT at the default").toBeGreaterThanOrEqual(8 - GAP_SLACK);

  // A bigger gap in Settings lays the course out again, further off.
  await page.getByTestId("settings-button").click();
  await page.getByTestId("settings-section-appearance").click();
  await expect(page.getByTestId("setting-line-node-gap")).toHaveValue("8");
  await page.getByTestId("setting-line-node-gap").selectOption("16");
  await page.keyboard.press("Escape");
  await expect.poll(async () => leastGap(await steady(page)), { timeout: 30_000 }).toBeGreaterThanOrEqual(16 - GAP_SLACK);

  // Remembered across a reload.
  await page.reload();
  await page.getByTestId("settings-button").click();
  await page.getByTestId("settings-section-appearance").click();
  await expect(page.getByTestId("setting-line-node-gap")).toHaveValue("16");
});
