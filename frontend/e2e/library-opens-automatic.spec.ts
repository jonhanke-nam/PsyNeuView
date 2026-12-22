/**
 * #985 (owner, 2026-12-22): a PsyNeuLink Library model opens in Automatic,
 * in show_graph's arrangement, the gold standard (#950). The layout
 * PsyNeuView ships for it (`backend/reference_models/<name>.pnlview.json`)
 * is one click away, under Custom ▾, as "Library layout".
 *
 * Each Library model that ships a layout is opened from a temporary
 * `psyneulink/library/models/` declared as a GitHub install (as in
 * library-drag-undo.spec.ts), and put back in `finally`. A shipped file with
 * `"opensOnLibraryLayout": true` would open on its Library layout instead
 * (the #950 review's switch, tested in backend/tests/test_library_layout.py).
 */
import type { Page } from "@playwright/test";
import { copyFileSync, mkdirSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";
import { mutatingTest as test, expect } from "./test-base";
import { declareInstall, openModelFromPath } from "./pnl-install";

const REFERENCE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "backend", "reference_models");

/** Library models that ship a layout: their Library file name, and the Reference Model whose layout it is (routes.py REFERENCE_MODELS). */
const LIBRARY_WITH_LAYOUT: { library: string; reference: string }[] = [
  { library: "Cohen_Huston1994_horse_race", reference: "Cohen_Huston1994_horse_race" },
  { library: "Cohen_Huston1994", reference: "Cohen_Huston1994" },
  { library: "Kalanthroff_PCTC_2018", reference: "Kalanthroff_PCTC_2018" },
  { library: "GilzenratModel", reference: "GilzenratModel" },
  { library: "Nieuwenhuis2005Model", reference: "Nieuwenhuis2005Model" },
  { library: "MontagueDayanSejnowski96", reference: "MontagueDayanSejnowski96" },
  { library: "Botvinick_conflict_monitoring_model", reference: "Botvinick_conflict_monitoring_model" },
  { library: "Giallanza2024_EGO_Study2", reference: "Giallanza2024_ego_study2" },
];

/** A PsyNeuLink tree whose Library holds the model: the active one's file when it has it, else the Reference Model's. */
async function libraryTree(page: Page, m: (typeof LIBRARY_WITH_LAYOUT)[number]) {
  const lib = (await (await page.request.get("/api/library-models")).json()).models as { name: string; path: string }[];
  const source = lib.find((x) => x.name === m.library)?.path ?? path.join(REFERENCE_DIR, `${m.reference}.py`);
  const root = mkdtempSync(path.join(tmpdir(), "pnl-library-auto-"));
  const models = path.join(root, "psyneulink", "library", "models");
  mkdirSync(models, { recursive: true });
  const model = path.join(models, `${m.library}.py`);
  copyFileSync(source, model);
  return { root, model };
}

for (const m of LIBRARY_WITH_LAYOUT) {
  test(`${m.library} from the Library opens in Automatic, show_graph's arrangement, with its Library layout under Custom (#985)`, { tag: "@ci" }, async ({ page }) => {
    test.setTimeout(150_000);
    const { root, model } = await libraryTree(page, m);
    try {
      await declareInstall(page, "github", root);
      await openModelFromPath(page, model);

      const layoutSwitch = page.getByTestId("layout-switch");
      await expect(layoutSwitch).toHaveAttribute("data-mode", "auto");
      await expect(layoutSwitch).toHaveAttribute("data-style", "showgraph");

      // The Library layout is listed under Custom ▾, by name, …
      await page.getByTestId("layout-custom-menu-button").click();
      await expect(page.getByTestId("custom-layout-option-library")).toContainText("Library layout");
      await page.keyboard.press("Escape");
      // … and Custom shows it.
      await page.getByTestId("layout-switch-custom").click();
      await expect(layoutSwitch).toHaveAttribute("data-mode", "custom");
    } finally {
      await declareInstall(page, null);
    }
  });
}
