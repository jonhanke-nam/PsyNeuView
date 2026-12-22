/**
 * #991 (owner, on 0.6.24-rc1): Custom ▾ called the owner's own saved layout
 * "Library layout". Their conflict monitoring model, opened from the
 * PsyNeuLink Library, had a layout file of positions dragged by hand (long
 * decimals, unlike every shipped version), and that was listed as the
 * Library layout; the layout PsyNeuView ships wasn't listed at all.
 *
 * The rule: "Library layout" is only ever the layout PsyNeuView ships
 * (`backend/reference_models/<name>.pnlview.json`), always listed, opening as
 * shipped. A user's own saved positions are "My layout". A saved file equal
 * to the shipped layout is no layout of the user's own: the model opens in
 * Automatic (#985) with only the Library layout listed.
 *
 * Each test opens Botvinick's model from a temporary
 * `psyneulink/library/models/` declared as a GitHub install (as in
 * library-opens-automatic.spec.ts), with its layout file written first
 * through the API, the way an older PsyNeuView left it.
 */
import type { Page } from "@playwright/test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";
import { mutatingTest as test, expect, canvasNode } from "./test-base";
import { declareInstall, openModelFromPath } from "./pnl-install";

const NAME = "Botvinick_conflict_monitoring_model";
const REFERENCE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "backend", "reference_models");
type Positions = Record<string, { x: number; y: number }>;
const SHIPPED = JSON.parse(readFileSync(path.join(REFERENCE_DIR, `${NAME}.pnlview.json`), "utf8")) as { positions: Positions };

async function libraryTree(page: Page) {
  const lib = (await (await page.request.get("/api/library-models")).json()).models as { name: string; path: string }[];
  const source = lib.find((x) => x.name === NAME)?.path ?? path.join(REFERENCE_DIR, `${NAME}.py`);
  const root = mkdtempSync(path.join(tmpdir(), "pnl-library-label-"));
  const models = path.join(root, "psyneulink", "library", "models");
  mkdirSync(models, { recursive: true });
  const model = path.join(models, `${NAME}.py`);
  copyFileSync(source, model);
  return { root, model };
}

async function putLayout(page: Page, model: string, token: string, content: string) {
  const r = await page.request.post("/api/model/sidecars/put-layout-file", { data: { file_path: model, name: token, content } });
  expect(r.ok(), `put-layout-file: ${r.status()}`).toBe(true);
}

async function layoutText(page: Page, model: string, token: string): Promise<string | null> {
  const r = await page.request.post("/api/model/sidecars/layout-file", { data: { file_path: model, name: token } });
  expect(r.ok(), `layout-file: ${r.status()}`).toBe(true);
  return ((await r.json()) as { content: string | null }).content;
}

/** A node's place on the graph (flow coordinates). */
function placeOf(page: Page, name: string) {
  return canvasNode(page, name).first().evaluate((el) => {
    const m = /translate\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px\s*\)/.exec((el as HTMLElement).style.transform);
    return m ? { x: Math.round(Number(m[1])), y: Math.round(Number(m[2])) } : null;
  });
}

/** Where COLOR HIDDEN is from WORD HIDDEN, on screen. */
async function apart(page: Page) {
  const [w, c] = [await placeOf(page, "WORD HIDDEN"), await placeOf(page, "COLOR HIDDEN")];
  return w && c ? { dx: c.x - w.x, dy: c.y - w.y } : null;
}

/** The model's layouts, as Custom ▾ has them. */
async function layoutsOf(page: Page, model: string) {
  const r = await page.request.post("/api/model/sidecars/list", { data: { file_path: model } });
  expect(r.ok(), `sidecars/list: ${r.status()}`).toBe(true);
  return ((await r.json()) as { layouts: { name: string; token?: string; label?: string; active: boolean }[] }).layouts;
}

/** Bend the longest line: press on the middle of its stroke and drag sideways. */
async function bendLongestLine(page: Page) {
  const at = await page.evaluate(() => {
    let best: SVGPathElement | null = null;
    for (const el of document.querySelectorAll<SVGPathElement>(".projection-edge-hit")) {
      if (!best || el.getTotalLength() > best.getTotalLength()) best = el;
    }
    const p = best!;
    const pt = p.getPointAtLength(p.getTotalLength() / 2);
    const m = p.getScreenCTM()!;
    return { x: pt.x * m.a + pt.y * m.c + m.e, y: pt.x * m.b + pt.y * m.d + m.f };
  });
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(at.x + 5 * i, at.y + 4 * i);
  await page.mouse.up();
}

const shippedApart = {
  dx: SHIPPED.positions.color_hidden_layer.x - SHIPPED.positions.word_hidden_layer.x,
  dy: SHIPPED.positions.color_hidden_layer.y - SHIPPED.positions.word_hidden_layer.y,
};

test.describe("the Library layout is only ever the shipped one (#991)", { tag: "@ci" }, () => {
  test("a hand-moved layout is My layout; the Library layout is listed too and opens as shipped", async ({ page }) => {
    test.setTimeout(150_000);
    const { root, model } = await libraryTree(page);
    try {
      await declareInstall(page, "github", root);
      // The owner's file: positions dragged by hand, unlike every shipped version.
      const mine = structuredClone(SHIPPED.positions);
      mine.color_hidden_layer = { x: mine.color_hidden_layer.x + 57.123456, y: mine.color_hidden_layer.y + 83.987654 };
      const fixture = JSON.stringify({ version: 1, positions: mine }, null, 2) + "\n";
      await putLayout(page, model, "Default", fixture);
      await openModelFromPath(page, model);

      // It opens on the user's own layout, in Custom, named "My layout".
      const layoutSwitch = page.getByTestId("layout-switch");
      await expect(layoutSwitch).toHaveAttribute("data-mode", "custom");
      await expect(page.getByTestId("layout-switch-custom")).toHaveText("Custom: My layout");
      await expect.poll(() => apart(page), { timeout: 15_000 }).toEqual({ dx: shippedApart.dx + 57, dy: shippedApart.dy + 84 });

      // Custom ▾ lists both: the shipped Library layout, and My layout, in use.
      await page.getByTestId("layout-custom-menu-button").click();
      const library = page.getByTestId("custom-layout-option-library");
      await expect(library).toContainText("Library layout");
      await expect(library).toHaveAttribute("aria-pressed", "false");
      await expect(page.getByTestId("custom-layout-option-Default")).toContainText("My layout");
      await expect(page.getByTestId("custom-layout-option-Default")).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByTestId("custom-layout-rename-library")).toHaveCount(0);

      // Picking the Library layout shows it as shipped.
      await library.click();
      await expect(page.getByTestId("layout-switch-custom")).toHaveText("Custom: Library layout");
      await expect.poll(() => apart(page), { timeout: 15_000 }).toEqual(shippedApart);

      // The user's own file is untouched; the shipped layout has a file of its own.
      expect(await layoutText(page, model, "Default"), "My layout is unchanged").toBe(fixture);
      const lib = JSON.parse((await layoutText(page, model, "Library"))!) as { positions: Positions; label: string };
      expect(lib.positions).toEqual(SHIPPED.positions);
      expect(lib.label).toBe("Library layout");
    } finally {
      await declareInstall(page, null);
    }
  });

  test("a saved layout equal to the shipped one is no layout of the user's own: Automatic, and only the Library layout", async ({ page }) => {
    test.setTimeout(150_000);
    const { root, model } = await libraryTree(page);
    try {
      await declareInstall(page, "github", root);
      await putLayout(page, model, "Default", JSON.stringify({ version: 1, positions: SHIPPED.positions }, null, 2) + "\n");
      await openModelFromPath(page, model);

      const layoutSwitch = page.getByTestId("layout-switch");
      await expect(layoutSwitch).toHaveAttribute("data-mode", "auto");
      await expect(page.getByTestId("layout-switch-custom")).toHaveText("Custom");
      await page.getByTestId("layout-custom-menu-button").click();
      await expect(page.getByTestId("custom-layout-option-library")).toContainText("Library layout");
      await expect(page.getByTestId("layout-custom-menu").locator('[data-testid^="custom-layout-option-"]')).toHaveCount(1);
      await page.getByTestId("custom-layout-option-library").click();
      await expect(layoutSwitch).toHaveAttribute("data-mode", "custom");
      await expect.poll(() => apart(page), { timeout: 15_000 }).toEqual(shippedApart);
    } finally {
      await declareInstall(page, null);
    }
  });

  test("bending a line on the Library layout makes My layout; Undo goes back, and the Library layout's file is never written (#993)", async ({ page }) => {
    test.setTimeout(150_000);
    const { root, model } = await libraryTree(page);
    try {
      await declareInstall(page, "github", root);
      const shipped = JSON.stringify({ version: 1, positions: SHIPPED.positions }, null, 2) + "\n";
      await putLayout(page, model, "Default", shipped);
      await openModelFromPath(page, model);
      await page.getByTestId("layout-custom-menu-button").click();
      await page.getByTestId("custom-layout-option-library").click();
      await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-mode", "custom");
      await expect.poll(() => apart(page), { timeout: 15_000 }).toEqual(shippedApart);
      await page.locator(".react-flow__controls-fitview").click();

      // The bend makes a layout of the user's own, shown at once, and is saved there.
      await bendLongestLine(page);
      await expect(page.getByTestId("layout-switch-custom")).toHaveText("Custom: My layout", { timeout: 15_000 });
      await expect(page.getByTestId("undo-button")).toHaveAttribute("data-tip", /^Undo: Reshaped arrow /);
      await expect
        .poll(async () => {
          const mine = (await layoutsOf(page, model)).find((l) => l.label === "My layout");
          if (!mine?.token) return 0;
          const text = await layoutText(page, model, mine.token);
          return Object.keys((text && (JSON.parse(text) as { edgeRoutes?: object }).edgeRoutes) || {}).length;
        }, { timeout: 15_000 })
        .toBeGreaterThan(0);
      expect(await layoutText(page, model, "Default"), "the Library layout is unchanged").toBe(shipped);

      // Undo takes My layout away and shows the Library layout, its file still as shipped.
      await page.getByTestId("undo-button").click();
      await expect(page.getByTestId("layout-switch-custom")).toHaveText("Custom", { timeout: 15_000 });
      await expect.poll(async () => (await layoutsOf(page, model)).map((l) => l.label ?? l.name)).toEqual(["Default"]);
      await expect.poll(() => apart(page), { timeout: 15_000 }).toEqual(shippedApart);
      // Anything Undo might write has had its chance.
      await page.waitForTimeout(1500);
      expect(await layoutText(page, model, "Default"), "the Library layout is unchanged after Undo").toBe(shipped);
    } finally {
      await declareInstall(page, null);
    }
  });
});
