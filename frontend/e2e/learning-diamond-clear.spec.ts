/**
 * With learning shown, no line passes through a learned projection's diamond,
 * or within the gap of one, in any layout (#572, design principle 3).
 *
 * TD Learning (Montague, Dayan & Sejnowski 1996) with learning shown draws its
 * projection from SAMPLE to Action Selection as show_graph does: a diamond of
 * its own between the two (#469). Its Action Selection → PredictionError line
 * used to run straight through that diamond. The diamond counts as a node for
 * the router (Layered, Custom), for the clearance pass in Like show_graph
 * (#525, clearCourses.ts) and for the nothing-hidden score.
 *
 * Scored as the nothing-hidden ratchet scores (src/utils/nothingHidden.ts):
 * lines through nodes, and lines within the default gap of a node they don't
 * join, must both be 0, diamonds included.
 *
 * PNV_DIAMOND_SHOTS=<folder> also saves a picture of each layout there.
 */
import type { Page } from "@playwright/test";
import path from "path";
import { mutatingTest as test, expect, closePalette } from "./test-base";
import { openModel, settledBoxes } from "./showGraphViews";
import { readGeometry } from "./nothingHiddenRead";
import { scoreGeometry } from "../src/utils/nothingHidden";

test.use({ viewport: { width: 1500, height: 950 } });

const TD = "reference_models/MontagueDayanSejnowski96.py";
const SHOTS = process.env.PNV_DIAMOND_SHOTS;

const layoutSelect = (page: Page) =>
  page.locator("select").filter({ has: page.locator("option", { hasText: "Like show_graph" }) }).first();

async function settledLines(page: Page) {
  await settledBoxes(page);
  const read = () =>
    page.getByTestId("graph-canvas").locator("path.react-flow__edge-path").evaluateAll((els) => els.map((e) => e.getAttribute("d")));
  let last = JSON.stringify(await read());
  for (let i = 0; i < 25; i++) {
    await page.waitForTimeout(300);
    const now = JSON.stringify(await read());
    if (now === last) break;
    last = now;
  }
}

/** Score the canvas as drawn; returns what passes through or near a diamond, and the score. */
async function scoreNow(page: Page, name: string) {
  await page.getByTestId("graph-canvas").locator(".react-flow__controls-fitview").click();
  await settledLines(page);
  if (SHOTS) await page.getByTestId("graph-canvas").screenshot({ path: path.join(SHOTS, `${name}.png`) });
  const geo = await readGeometry(page);
  const s = scoreGeometry(geo);
  return { s, geo };
}

test("TD Learning with learning shown: no line through or beside the learning diamond, in every layout", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/");
  await closePalette(page);
  await openModel(page, TD);

  // Show learning (it starts hidden, #527).
  await page.getByTestId("graph-view-options-button").click();
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/model/load") && r.request().method() === "POST" && r.ok(), { timeout: 60_000 }),
    page.getByTestId("graph-view-option-learning").click(),
  ]);
  await page.keyboard.press("Escape");
  await expect(page.locator(".react-flow__node-learnedProjectionNode")).toHaveCount(1);
  await settledLines(page);

  const results: Record<string, ReturnType<typeof scoreGeometry>> = {};
  const custom = page.getByRole("button", { name: /^Layout: Custom$/ });
  if (await custom.isVisible().catch(() => false)) {
    results.Custom = (await scoreNow(page, "custom")).s;
    await custom.click();
    await settledLines(page);
  }
  await layoutSelect(page).selectOption("layered");
  await settledLines(page);
  results.Layered = (await scoreNow(page, "layered")).s;
  await layoutSelect(page).selectOption("showgraph");
  await settledLines(page);
  const sg = await scoreNow(page, "like-show-graph");
  results["Like show_graph"] = sg.s;

  // The diamond is drawn and read as a node.
  const diamond = await page.locator(".react-flow__node-learnedProjectionNode").getAttribute("data-id");
  expect(sg.geo.nodes.map((n) => n.id), "the diamond is scored as a node").toContain(diamond);

  for (const [layout, s] of Object.entries(results)) {
    expect(s.throughNodePairs, `${layout}: lines through nodes (${s.worst.join("; ")})`).toBe(0);
    expect(s.nearNodePairs, `${layout}: lines within the gap of a node (${s.worst.join("; ")})`).toBe(0);
  }
});
