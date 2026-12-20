/**
 * #913, the owner's choice C (2026-12-20): Automatic means Standard, and the
 * two models whose Standard arrangement isn't yet as good as show_graph's,
 * EGO and Kalanthroff's PCTC, open as they always have, on the Library layout
 * PsyNeuView ships for them (`backend/reference_models/<name>.pnlview.json`,
 * hand-tuned in #385 and #420). Standard stays one click away, in Automatic ▾.
 *
 * Each opens in Custom, with every node of the shipped file where the file
 * puts it (relative to the first, as the view may be fitted anywhere).
 * Every other reference model that ships a layout is checked the same way.
 */
import type { Page } from "@playwright/test";
import { readdirSync, readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { mutatingTest as test, expect, canvasNode, closePalette } from "./test-base";

const REFERENCE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "backend", "reference_models");

/** A node's place on the graph (flow coordinates, not the screen's). */
function placeOf(page: Page, name: string) {
  return canvasNode(page, name).first().evaluate((el) => {
    const m = /translate\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px\s*\)/.exec((el as HTMLElement).style.transform);
    return m ? { x: Math.round(Number(m[1])), y: Math.round(Number(m[2])) } : null;
  });
}

// Every reference model that ships a layout (its default one; named variants
// such as `stroop_reference_with_lc.1` are picked by hand). EGO is the one with
// a nested composition: its layout was made in the nested view and opens the
// inlined view, the default, too (CI run 50651653963 caught it opening in
// Automatic).
const SHIPPED = readdirSync(REFERENCE_DIR)
  .filter((f) => /^[^.]+\.pnlview\.json$/.test(f))
  .map((f) => f.slice(0, -".pnlview.json".length))
  .sort();

for (const model of SHIPPED) {
  test(`${model} opens on its shipped Library layout, with Standard in Automatic ▾ (#913 C)`, { tag: "@ci" }, async ({ page }) => {
    test.setTimeout(120_000);
    const shipped = JSON.parse(readFileSync(path.join(REFERENCE_DIR, `${model}.pnlview.json`), "utf8")).positions as Record<
      string,
      { x: number; y: number }
    >;
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto("/");
    await closePalette(page);
    await page.getByTestId("open-menu").click();
    await page.getByTestId("open-menu-open-from-path").click();
    const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
    await prompt.fill(path.join(REFERENCE_DIR, `${model}.py`));
    const [loaded] = await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/model/load") && (r.request().postData() ?? "").includes(`${model}.py`), {
        timeout: 60_000,
      }),
      prompt.press("Enter"),
    ]);
    const body = (await loaded.json()) as {
      model: { compositions: { nodes?: { name: string; varName?: string | null; kind?: string }[] }[] };
    };
    await expect(page.getByTestId("graph-canvas").locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });

    // On its Library layout: Custom, not Automatic.
    await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-mode", "custom");

    // Every node the file places, where it places it.
    // Its mechanisms (a nested composition's frame is sized round its members;
    // a learning node starts hidden, #527).
    const names = (body.model.compositions[0].nodes ?? [])
      .filter((m) => m.kind === "mechanism" && m.varName && shipped[m.varName])
      .map((m) => ({ name: m.name, key: m.varName! }));
    expect(names.length, "nodes the shipped layout places").toBeGreaterThanOrEqual(2);
    const [first] = names;
    const want = names.map((m) => ({ name: m.name, dx: shipped[m.key].x - shipped[first.key].x, dy: shipped[m.key].y - shipped[first.key].y }));
    await expect
      .poll(async () => {
        const origin = await placeOf(page, first.name);
        if (!origin) return null;
        const got = [];
        for (const m of names) {
          const p = await placeOf(page, m.name);
          got.push(p ? { name: m.name, dx: p.x - origin.x, dy: p.y - origin.y } : null);
        }
        return got;
      }, { timeout: 15_000 })
      .toEqual(want);

    // Standard is still there to pick.
    await page.getByTestId("layout-automatic-menu-button").click();
    await expect(page.getByTestId("layout-style-option-layered")).toBeVisible();
    await page.keyboard.press("Escape");
  });
}
