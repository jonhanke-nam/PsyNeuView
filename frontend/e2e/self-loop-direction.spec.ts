/**
 * Self-loops travel downward by default, and the setting turns them upward
 * (#597). A loop leaves its node at its higher end and comes back at its lower
 * end, so its arrowhead points down. Where it sits doesn't change with the
 * direction: it follows show_graph's own placement (show_graph's right) in
 * every layout, moving only where that would put it on another line or node
 * (#464). Botvinick's conflict-monitoring model and Cohen & Huston (1994),
 * in Custom (their saved layouts), Auto Layered and Like show_graph.
 */
import { mutatingTest as test, expect, closePalette } from "./test-base";
import type { Page } from "@playwright/test";
import path from "path";
import { fileURLToPath } from "url";

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "backend");
const MODELS = ["Botvinick_conflict_monitoring_model.py", "Cohen_Huston1994.py"];

interface Loop {
  node: string;
  start: { x: number; y: number };
  end: { x: number; y: number };
  mid: { x: number; y: number };
  /** Just before and after the middle: which way the loop runs round its far side. */
  midBefore: { x: number; y: number };
  midAfter: { x: number; y: number };
  centre: { x: number; y: number };
  halfW: number;
}

async function loops(page: Page): Promise<Loop[]> {
  return page.getByTestId("graph-canvas").evaluate((canvas) =>
    Array.from(canvas.querySelectorAll<SVGPathElement>('path.react-flow__edge-path[data-self-loop="true"]')).map((p) => {
      const node = (p.getAttribute("data-ends") ?? "").split("\u0000")[0];
      const len = p.getTotalLength();
      const at = (l: number) => {
        const q = p.getPointAtLength(l);
        return { x: q.x, y: q.y };
      };
      // The node's box in the same (flow) units, through the path's own transform.
      const inv = p.getScreenCTM()!.inverse();
      const r = canvas.querySelector(`.react-flow__node[data-id="${CSS.escape(node)}"]`)!.getBoundingClientRect();
      const a = new DOMPoint(r.left, r.top).matrixTransform(inv), b = new DOMPoint(r.right, r.bottom).matrixTransform(inv);
      return {
        node,
        start: at(0),
        end: at(len),
        mid: at(len / 2),
        midBefore: at(len / 2 - 4),
        midAfter: at(len / 2 + 4),
        centre: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        halfW: (b.x - a.x) / 2,
      };
    }),
  );
}

async function steadyLoops(page: Page): Promise<Loop[]> {
  let last = "";
  for (let i = 0; i < 20; i++) {
    const now = await loops(page);
    const key = JSON.stringify(now.map((l) => [l.start, l.end].map((p) => [Math.round(p.x), Math.round(p.y)])));
    if (key === last && now.length) return now;
    last = key;
    await page.waitForTimeout(400);
  }
  return loops(page);
}

/**
 * Every loop travels the given way: downward leaves at its higher end, comes
 * back at its lower end, and runs downward round its far side. (At the node
 * its arrowhead points into the node, as show_graph's does.)
 */
function expectDirection(ls: Loop[], way: "down" | "up", where: string) {
  for (const l of ls) {
    const sideways = Math.abs(l.mid.x - l.centre.x) > l.halfW * 0.5; // on the left or right, not above or below
    if (!sideways) continue; // ends level: no higher or lower end
    const sign = way === "down" ? 1 : -1;
    expect(sign * (l.end.y - l.start.y), `${where}: ${l.node}'s loop leaves at its ${way === "down" ? "higher" : "lower"} end`).toBeGreaterThan(2);
    expect(sign * (l.midAfter.y - l.midBefore.y), `${where}: ${l.node}'s loop runs ${way} round its far side`).toBeGreaterThan(0);
  }
}

const layoutSelect = (page: Page) =>
  page.locator("select").filter({ has: page.locator("option", { hasText: "Like show_graph" }) }).first();

async function setDirection(page: Page, value: "down" | "up") {
  await page.getByTestId("settings-button").click();
  await page.getByTestId("settings-section-appearance").click();
  await page.getByTestId("setting-self-loop-direction").selectOption(value);
  await page.keyboard.press("Escape");
}

test("self-loops travel downward by default, where show_graph puts them, and the setting turns them upward", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(4 * 60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await closePalette(page);
  let checked = 0, onRight = 0;
  for (const model of MODELS) {
    await page.goto("/");
    await closePalette(page);
    await page.getByRole("button", { name: /Open/ }).first().click();
    await page.getByRole("button", { name: "Open from path…" }).click();
    const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
    await prompt.fill(path.join(BACKEND_DIR, "reference_models", model));
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/model/load") && r.ok(), { timeout: 60_000 }),
      prompt.press("Enter"),
    ]);
    await expect(page.locator('path[data-self-loop="true"]').first()).toBeAttached({ timeout: 60_000 });

    const layouts: { name: string; go: () => Promise<void> }[] = [
      { name: "as it opens", go: async () => {} },
      { name: "Auto Layered", go: async () => { await layoutSelect(page).selectOption("layered"); } },
      { name: "Like show_graph", go: async () => { await layoutSelect(page).selectOption("showgraph"); } },
    ];
    for (const { name, go } of layouts) {
      const where = `${model}, ${name}`;
      await go();
      const down = await steadyLoops(page);
      expect(down.length, `${where}: loops drawn`).toBeGreaterThan(0);
      expectDirection(down, "down", where);
      // show_graph's right, unless that spot would hide something.
      for (const l of down) if (l.mid.x > l.centre.x + l.halfW * 0.5) onRight++;

      await setDirection(page, "up");
      await expect.poll(async () => (await loops(page)).every((l, i) => Math.abs(l.start.y - down[i].start.y) > 1 || Math.abs(l.mid.x - l.centre.x) <= l.halfW * 0.5), { timeout: 15_000 }).toBe(true);
      const up = await steadyLoops(page);
      expectDirection(up, "up", where);
      // Same place: only the way round changes.
      up.forEach((l, i) => {
        expect(Math.hypot(l.mid.x - down[i].mid.x, l.mid.y - down[i].mid.y), `${where}: ${l.node}'s loop stays put`).toBeLessThan(2);
      });
      await setDirection(page, "down");
      checked += down.length;
    }
  }
  expect(checked).toBeGreaterThan(4);
  // Most sit on the right, as show_graph draws them.
  expect(onRight / checked).toBeGreaterThan(0.5);
});
