/**
 * Moving a node on a read-only PsyNeuLink Library model is an Undo step,
 * each move its own (#607). The first move makes a custom layout of the
 * user's own, "My layout" (#991), and the Library layout keeps its positions
 * and stays in Custom ▾ (#913, owner 2026-12-19); undoing that move takes
 * "My layout" away again.
 *
 * Found on rc3: the horse race opened from the PsyNeuLink Library, WORDS
 * HIDDEN moved twice, and ⌘Z said "Nothing to undo". A move that changed
 * only positions was dropped as a repeat of the step before (fixed in #918,
 * whose spec moves a node of an ordinary model). Here the same thing is done
 * the way the owner did it: a Library model of a PsyNeuLink PsyNeuView
 * manages, so its code is read only; it opens in Automatic (#985) and Custom
 * shows its shipped layout.
 *
 * The Library is a temporary `psyneulink/library/models/` holding the horse
 * race, declared as a GitHub install through `/api/test/pnl-install` (as in
 * own-checkout-editable.spec.ts) and put back in `finally`. Its layout file
 * is PsyNeuView's, written to the layouts folder (#1321): the Library's own
 * folder must hold only the model, byte for byte as it was.
 */
import type { Page } from "@playwright/test";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";
import { mutatingTest as test, expect, canvasNode, closePalette, fitGraph } from "./test-base";
import { declareInstall } from "./pnl-install";
import { modLabel } from "./hostPlatform";
import { tryToType } from "./readOnlyBox";

const FILE = "Cohen_Huston1994_horse_race.py";
const NODE = "WORDS HIDDEN";
const REFERENCE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "backend", "reference_models", FILE);

/** A PsyNeuLink tree whose Library holds the horse race: the active one's file when it has it, else ours. */
async function libraryTree(page: Page) {
  const lib = (await (await page.request.get("/api/library-models")).json()).models as { name: string; path: string }[];
  const source = lib.find((m) => m.name === "Cohen_Huston1994_horse_race")?.path ?? REFERENCE;
  const root = mkdtempSync(path.join(tmpdir(), "pnl-library-undo-"));
  const models = path.join(root, "psyneulink", "library", "models");
  mkdirSync(models, { recursive: true });
  const model = path.join(models, FILE);
  copyFileSync(source, model);
  return { root, model };
}

/** Every file under a folder, relative to it. */
function filesUnder(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) out.push(path.relative(dir, p));
    }
  };
  if (existsSync(dir)) walk(dir);
  return out.sort();
}

/** A node's place on the graph (flow coordinates, not the screen's). */
function placeOf(page: Page, name: string) {
  return canvasNode(page, name).first().evaluate((el) => {
    const m = /translate\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px\s*\)/.exec((el as HTMLElement).style.transform);
    return m ? { x: Math.round(Number(m[1])), y: Math.round(Number(m[2])) } : null;
  });
}

const saved = (page: Page) =>
  page.waitForResponse((r) => r.url().includes("/api/model/save-layout"), { timeout: 15_000 });

/** Drag a node by its middle, and wait for its layout to be written. */
async function drag(page: Page, name: string, dx: number, dy: number) {
  await fitGraph(page);
  const box = (await canvasNode(page, name).first().boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  const done = saved(page);
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
  const resp = await done;
  expect(resp.ok(), `save-layout: ${resp.status()}`).toBe(true);
}

/** The text of the model's Library layout file (the first, "Default"), as PsyNeuView keeps it. */
async function libraryLayoutText(page: Page, model: string): Promise<string | null> {
  const r = await page.request.post("/api/model/sidecars/layout-file", { data: { file_path: model, name: "Default" } });
  expect(r.ok(), `layout-file: ${r.status()}`).toBe(true);
  return ((await r.json()) as { content: string | null }).content;
}

const undoButton = (page: Page) => page.getByTestId("undo-button");
const undoTip = `Undo: Moved node ${NODE} (${modLabel("z")})`;

test("a Library model's node moves are each an Undo step, kept in a custom layout of your own, and only PsyNeuView's layout files are written (#607, #913)", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(180_000);
  const { root, model } = await libraryTree(page);
  const original = readFileSync(model);
  const layouts = path.join(process.env.PW_SESSION_TMP!, "layouts");
  try {
    await declareInstall(page, "github", root);
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto("/");
    await closePalette(page);

    // The normal way: File ▸ Open, the PsyNeuLink Library section (#712).
    await page.getByTestId("open-menu").click();
    if (!(await page.getByTestId("file-menu-open-list").isVisible())) await page.getByTestId("file-menu-open").click();
    await page
      .getByTestId("open-menu-list")
      .locator(`button[data-tip$="library/models/${FILE}"]`)
      .first()
      .click();
    await expect(canvasNode(page, NODE).first()).toBeVisible({ timeout: 60_000 });
    // #985: it opens in Automatic; its Library layout is under Custom.
    await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-mode", "auto");
    await page.getByTestId("layout-switch-custom").click();
    await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-mode", "custom");

    // Its shipped layout: the hidden layers in a row, WORDS 340 left of COLORS
    // (Cohen_Huston1994_horse_race.pnlview.json), not the automatic layout.
    await expect.poll(async () => {
      const [w, c] = [await placeOf(page, NODE), await placeOf(page, "COLORS HIDDEN")];
      return w && c ? { dx: c.x - w.x, dy: c.y - w.y } : null;
    }, { timeout: 15_000 }).toEqual({ dx: 340, dy: 0 });

    const start = (await placeOf(page, NODE))!;
    const shipped = await libraryLayoutText(page, model);
    expect(shipped, "the Library layout is there").not.toBeNull();
    await expect(page.getByTestId("layout-switch-custom")).toHaveText("Custom");
    await drag(page, NODE, 0, 90);
    const first = (await placeOf(page, NODE))!;
    expect(first, "the first move moved it").not.toEqual(start);
    await expect(undoButton(page)).toHaveAttribute("data-tip", undoTip);
    // #913: the move made a custom layout of the user's own, now shown.
    await expect(page.getByTestId("layout-switch-custom")).toHaveText("Custom: My layout");

    await drag(page, NODE, 120, 0);
    const second = (await placeOf(page, NODE))!;
    expect(second, "the second move moved it").not.toEqual(first);
    await expect(undoButton(page)).toHaveAttribute("data-tip", undoTip);

    // Neither move changed the Library layout, which Custom ▾ still offers.
    expect(await libraryLayoutText(page, model), "the Library layout is unchanged").toBe(shipped);
    await page.getByTestId("layout-custom-menu-button").click();
    await expect(page.getByTestId("custom-layout-option-library")).toContainText("Library layout");
    await page.keyboard.press("Escape");

    // ⌘Z from the graph, as the owner pressed it: the second move goes, then the first.
    await canvasNode(page, NODE).first().click();
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => placeOf(page, NODE), { timeout: 10_000 }).toEqual(first);
    await expect(undoButton(page), "the first move is still there to undo").toHaveAttribute("data-tip", undoTip);

    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => placeOf(page, NODE), { timeout: 10_000 }).toEqual(start);
    await expect(undoButton(page)).not.toHaveAttribute("data-tip", undoTip);
    // Undoing the first move took "My layout" away: the Library layout shows, as shipped.
    await expect(page.getByTestId("layout-switch-custom")).toHaveText("Custom");

    // The code is still read only.
    await tryToType(page);

    // The Library's own file is never written; its folder holds only the model.
    // The layout went to PsyNeuView's layouts folder instead (#1321).
    expect(readFileSync(model).equals(original), "the Library file is unchanged").toBe(true);
    expect(filesUnder(root)).toEqual([path.join("psyneulink", "library", "models", FILE)]);
    expect(
      filesUnder(layouts).filter((f) => path.basename(f).startsWith("Cohen_Huston1994_horse_race") && f.endsWith(".json")).length,
      `a layout file for the horse race in ${layouts}`,
    ).toBeGreaterThan(0);
  } finally {
    await declareInstall(page, null);
  }
});
