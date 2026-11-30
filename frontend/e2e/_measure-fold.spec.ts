/**
 * How long folding and unfolding a composition takes, in each view (#467).
 *
 * For EGO (its EM composition) and the nested-compositions demo (its
 * inner_comp), opened from a path, in each of the three views (nested,
 * flattened, PyTorch where the model has it): press Collapse, then Expand,
 * and time each from the press to the graph settled (the same "settled" as
 * the performance baseline, perf.ts). Also counts the model loads each press
 * makes. Several runs; prints the medians as a table for docs/performance.md.
 *
 * Folding in the flattened or PyTorch view shows the model nested, so there
 * the Expand that follows is in the nested view.
 *
 * Run:
 *   npx vite build
 *   PERF_FOLD=1 PW_PROD_PORT=<port> npx playwright test e2e/_measure-fold.spec.ts
 * Options: PERF_RUNS=5 (default 3), PERF_LAYOUT=showgraph (the layout to pick
 * first; default: as the app opens).
 *
 * Not in CI: measurement: only records timings; the CI checks are fold-without-reload.spec.ts and perf-smoke.spec.ts.
 */
import { mutatingTest as test, expect, closePalette, fitGraph } from "./test-base";
import type { Page } from "@playwright/test";
import path from "path";
import { fileURLToPath } from "url";
import { graphIds, installProbes, median, round, startClock, waitGraph } from "./perf";

const RUN = !!process.env.PERF_FOLD;
const RUNS = Number(process.env.PERF_RUNS ?? 3);
const LAYOUT = process.env.PERF_LAYOUT ?? "";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND = path.resolve(__dirname, "..", "..", "backend");
const MODELS = [
  { name: "EGO", file: path.join(BACKEND, "reference_models", "Giallanza2024_ego_study2.py"), comp: "EM" },
  { name: "Nested demo", file: path.join(BACKEND, "demos", "nested_compositions.py"), comp: "inner_comp" },
];

const viewMenu = (page: Page) =>
  page.locator("select").filter({ has: page.locator("option", { hasText: "Flatten (all compositions)" }) }).first();

async function openFromPath(page: Page, file: string) {
  await page.goto("/");
  await closePalette(page);
  await page.getByRole("button", { name: /Open/ }).first().click();
  await page.getByRole("button", { name: "Open from path…" }).click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await startClock(page);
  await prompt.press("Enter");
  await waitGraph(page, { needChange: false });
}

/** The view menu's value for a view, or null when the model has none. */
async function viewValue(page: Page, view: "nested" | "flat" | "pytorch"): Promise<string | null> {
  if (view === "flat") return "__flat__";
  return viewMenu(page).evaluate((el, view) => {
    const opts = [...(el as HTMLSelectElement).options];
    const o = view === "pytorch"
      ? opts.find((x) => /PyTorch/.test(x.text) && !x.disabled)
      : opts.find((x) => x.value !== "__flat__" && !/PyTorch/.test(x.text));
    return o?.value ?? null;
  }, view);
}

async function pressTimed(page: Page, label: string) {
  const canvas = page.getByTestId("graph-canvas");
  const button = canvas.getByRole("button", { name: label, exact: true }).first();
  await expect(button).toBeVisible({ timeout: 30_000 });
  // In view, clear of the toolbars.
  await fitGraph(page);
  const prev = await graphIds(page);
  let loads = 0;
  const onReq = (r: { url(): string }) => {
    if (r.url().includes("/api/model/load")) loads++;
  };
  page.on("request", onReq);
  await startClock(page);
  await button.click();
  const t = await waitGraph(page, { prevIds: prev });
  page.off("request", onReq);
  return { ms: t.settled, loads };
}

test.describe("fold and unfold timings (#467)", () => {
  test.skip(!RUN, "measurement: set PERF_FOLD=1");
  test.setTimeout(30 * 60_000);

  test("fold and unfold, each model and view", async ({ page }) => {
    await installProbes(page);
    const rows: string[] = [];
    for (const m of MODELS) {
      for (const view of ["nested", "flat", "pytorch"] as const) {
        const fold: number[] = [];
        const unfold: number[] = [];
        let loads = "";
        let skipped = false;
        for (let i = 0; i < RUNS; i++) {
          await openFromPath(page, m.file);
          if (LAYOUT) {
            await startClock(page);
            await page.locator('select:has(option[value="showgraph"])').selectOption(LAYOUT);
            await waitGraph(page, { needChange: false, quietMs: 300 });
          }
          const value = await viewValue(page, view);
          if (!value) {
            skipped = true;
            break;
          }
          if ((await viewMenu(page).inputValue()) !== value) {
            await startClock(page);
            await viewMenu(page).selectOption(value);
            await waitGraph(page, { needChange: false, quietMs: 300 });
          }
          // The nested view opens a composition folded (#395): open it first.
          const expand = page.getByTestId("graph-canvas").getByRole("button", { name: `Expand composition ${m.comp}`, exact: true });
          if (await expand.first().isVisible().catch(() => false)) await pressTimed(page, `Expand composition ${m.comp}`);
          const f = await pressTimed(page, `Collapse composition ${m.comp}`);
          const u = await pressTimed(page, `Expand composition ${m.comp}`);
          fold.push(f.ms);
          unfold.push(u.ms);
          loads = `${f.loads} / ${u.loads}`;
        }
        if (skipped) continue;
        const row = `| ${m.name} | ${view} | ${round(median(fold))} | ${round(median(unfold))} | ${loads} |`;
        rows.push(row);
        console.log(`[fold] ${row}  runs: fold ${fold.map(Math.round).join(",")} unfold ${unfold.map(Math.round).join(",")}`);
      }
    }
    console.log(["| Model | View | Fold (ms) | Unfold (ms) | Model loads (fold / unfold) |", "|---|---|---:|---:|---|", ...rows].join("\n"));
  });
});
