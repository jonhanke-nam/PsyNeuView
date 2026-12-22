/**
 * Review pictures for the owner's briefing (2026-12-22), from the #950 sheet
 * spec, brought up to devel after #985/#986 and #987/#989. Pictures only, not
 * a check; never merged.
 *
 * Each Library model with a shipped layout is opened as from the Library (as
 * library-opens-automatic.spec.ts does), so it opens the way a user sees it
 * now: Automatic, show_graph's arrangement. Four pictures per model:
 *   1 Library layout   (Custom ▸ Library layout)
 *   2 Standard         (Automatic ▾ ▸ Standard)
 *   3 show_graph       (Automatic, show_graph's arrangement: the default on open)
 *   4 PsyNeuLink       (the show_graph tab's own picture, as SVG and screenshot)
 * The two Stroop reference models (not in the Library) are opened from a path
 * with their shipped files beside them, as the #950 sheet did.
 */
import { mutatingTest as test, expect, closePalette, pickLayoutStyle } from "./test-base";
import type { Page } from "@playwright/test";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";
import { scoreGeometry } from "../src/utils/nothingHidden";
import { readGeometry } from "./nothingHiddenRead";
import { declareInstall } from "./pnl-install";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REFERENCE = path.resolve(__dirname, "..", "..", "backend", "reference_models");

const LIBRARY: { library: string; reference: string }[] = [
  { library: "Botvinick_conflict_monitoring_model", reference: "Botvinick_conflict_monitoring_model" },
  { library: "Cohen_Huston1994", reference: "Cohen_Huston1994" },
  { library: "Cohen_Huston1994_horse_race", reference: "Cohen_Huston1994_horse_race" },
  { library: "Giallanza2024_EGO_Study2", reference: "Giallanza2024_ego_study2" },
  { library: "GilzenratModel", reference: "GilzenratModel" },
  { library: "Kalanthroff_PCTC_2018", reference: "Kalanthroff_PCTC_2018" },
  { library: "MontagueDayanSejnowski96", reference: "MontagueDayanSejnowski96" },
  { library: "Nieuwenhuis2005Model", reference: "Nieuwenhuis2005Model" },
];
const STROOP = ["stroop_reference_basic", "stroop_reference_with_lc"];

async function open(page: Page, file: string) {
  await page.goto("/");
  await closePalette(page);
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await prompt.press("Enter");
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
  await expect(page.getByTestId("graph-canvas").locator(".react-flow__node").first()).toBeVisible({ timeout: 90_000 });
}

async function capture(page: Page, model: string, column: string) {
  await page.waitForTimeout(3000);
  const sw = page.getByTestId("layout-switch");
  const state = { mode: await sw.getAttribute("data-mode"), style: await sw.getAttribute("data-style") };
  const body = await page.getByTestId("graph-canvas").screenshot();
  await test.info().attach(`${model} - ${column}.png`, { body, contentType: "image/png" });
  const geo = await readGeometry(page);
  await test.info().attach(`${model} - ${column}.json`, {
    body: JSON.stringify({ model, column, state, score: scoreGeometry(geo), geometry: geo }),
    contentType: "application/json",
  });
}

async function showGraphOurs(page: Page, model: string) {
  await expect(page.locator(".react-flow__edge path.pnv-edge-showgraph").first()).toBeAttached({ timeout: 60_000 }).catch(() => {});
  await capture(page, model, "3 show_graph");
}

async function showGraphTab(page: Page, model: string) {
  await page.getByTestId("tab-show_graph").click();
  const picture = page.getByTestId("show-graph-picture");
  await expect(picture.locator("svg").first()).toBeAttached({ timeout: 120_000 });
  await page.waitForTimeout(1500);
  const svg = await picture.innerHTML();
  await test.info().attach(`${model} - 4 PsyNeuLink.svg`, { body: svg, contentType: "image/svg+xml" });
  const shot = await page.getByTestId("show-graph-viewport").screenshot();
  await test.info().attach(`${model} - 4 PsyNeuLink.png`, { body: shot, contentType: "image/png" });
  await page.getByTestId("tab-inspector").click().catch(() => {});
}

async function libraryLayout(page: Page, model: string, before?: string) {
  const sw = page.getByTestId("layout-switch");
  if ((await sw.getAttribute("data-mode")) !== "custom") {
    await page.getByTestId("layout-custom-menu-button").click();
    await page.getByTestId("custom-layout-option-Default").click();
    await page.keyboard.press("Escape").catch(() => {});
  }
  await expect(sw).toHaveAttribute("data-mode", "custom");
  // The shipped positions arrive after the switch: wait until the nodes have moved off
  // show_graph's arrangement (or 60 s, for a layout that matches it), then let them settle.
  const key = async () => JSON.stringify((await readGeometry(page)).nodes.map((n) => [n.id, Math.round(n.x0), Math.round(n.y0)]).sort());
  if (before) {
    await expect.poll(key, { timeout: 60_000, intervals: [1000] }).not.toBe(before).catch(() => {});
  }
  let last = "";
  for (let i = 0; i < 10; i++) {
    const k = await key();
    if (k === last) break;
    last = k;
    await page.waitForTimeout(1500);
  }
  await capture(page, model, "1 Library layout");
}

async function standard(page: Page, model: string) {
  await pickLayoutStyle(page, "layered");
  await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-style", "layered");
  await capture(page, model, "2 Standard");
}

for (const m of LIBRARY) {
  test(`brief ${m.library}: Library, Standard, show_graph and PsyNeuLink's show_graph`, { tag: "@brief1222" }, async ({ page }) => {
    test.setTimeout(400_000);
    await page.setViewportSize({ width: 1600, height: 1000 });
    const lib = (await (await page.request.get("/api/library-models")).json()).models as { name: string; path: string }[];
    const source = lib.find((x) => x.name === m.library)?.path ?? path.join(REFERENCE, `${m.reference}.py`);
    const root = mkdtempSync(path.join(tmpdir(), "pnl-brief-"));
    const models = path.join(root, "psyneulink", "library", "models");
    mkdirSync(models, { recursive: true });
    const file = path.join(models, `${m.library}.py`);
    copyFileSync(source, file);
    try {
      await declareInstall(page, "github", root);
      await open(page, file);
      const sw = page.getByTestId("layout-switch");
      // What a user sees on open (#985): Automatic, show_graph's arrangement.
      await test.info().attach(`${m.reference} - 0 opened.json`, {
        body: JSON.stringify({ mode: await sw.getAttribute("data-mode"), style: await sw.getAttribute("data-style") }),
        contentType: "application/json",
      });
      await showGraphOurs(page, m.reference);
      const before = JSON.stringify((await readGeometry(page)).nodes.map((n) => [n.id, Math.round(n.x0), Math.round(n.y0)]).sort());
      await showGraphTab(page, m.reference);
      await libraryLayout(page, m.reference, before);
      await standard(page, m.reference);
    } finally {
      await declareInstall(page, null);
    }
  });
}

function copyWith(name: string, withLayout: boolean): string {
  const dir = mkdtempSync(path.join(tmpdir(), "pnl-brief-ref-"));
  for (const f of readdirSync(REFERENCE)) {
    if (f === `${name}.py` || (withLayout && f.startsWith(`${name}.`))) copyFileSync(path.join(REFERENCE, f), path.join(dir, f));
  }
  return path.join(dir, `${name}.py`);
}

for (const model of STROOP) {
  test(`brief ${model}: Library, Standard, show_graph and PsyNeuLink's show_graph`, { tag: "@brief1222" }, async ({ page }) => {
    test.setTimeout(400_000);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await open(page, copyWith(model, true));
    await libraryLayout(page, model);
    await open(page, copyWith(model, false));
    await pickLayoutStyle(page, "showgraph");
    await showGraphOurs(page, model);
    await showGraphTab(page, model);
    await standard(page, model);
  });
}
