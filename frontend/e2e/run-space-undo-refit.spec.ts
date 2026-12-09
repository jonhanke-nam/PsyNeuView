/**
 * ⌘Z undoes the canvas's automatic re-fit (#533).
 *
 * A scratch copy of Botvinick at 1440 px: a line is typed into the code (a
 * model edit, a step in History), then the bottom panel is dragged taller,
 * and the graph re-fits to the smaller canvas. The toolbar's Undo then says
 * "Undo re-fit", and Redo is empty; ⌘Z restores the zoom and pan from just
 * before the re-fit, and Redo then offers "Redo re-fit"; the next ⌘Z undoes
 * the code edit (still there, in its place in the order).
 */
import { mutatingTest as test, expect, closePalette } from "./test-base";
import type { Page } from "@playwright/test";
import path from "path";
import { fileURLToPath } from "url";
import { copyFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = path.resolve(__dirname, "..", "..", "backend", "reference_models", "Botvinick_conflict_monitoring_model.py");

/** A copy of Botvinick of the test's own, to edit. */
function scratchModel(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "pnv-undo-refit-"));
  const to = path.join(dir, "botvinick_scratch.py");
  copyFileSync(SOURCE, to);
  return to;
}

const view = (page: Page) =>
  page.evaluate(() => {
    const m = new DOMMatrix(getComputedStyle(document.querySelector(".react-flow__viewport")!).transform);
    return [Math.round(m.e * 10) / 10, Math.round(m.f * 10) / 10, Math.round(m.a * 1e4) / 1e4];
  });

/** Wait until two reads of the view a moment apart agree. */
async function settledView(page: Page) {
  let last = JSON.stringify(await view(page));
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(150);
    const now = JSON.stringify(await view(page));
    if (now === last) break;
    last = now;
  }
  return view(page);
}


test.describe("Undo takes back an automatic re-fit (#533)", { tag: "@ci" }, () => {
  test("⌘Z restores the view from before the re-fit, then undoes the edit made before it", async ({ page }) => {
    test.setTimeout(180_000);
    const MODEL = scratchModel();
    await page.addInitScript(() => {
      localStorage.setItem("psyneuview_layout_code_visible", "true");
      localStorage.setItem("psyneuview_layout_bottom_visible", "true");
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.getByRole("button", { name: /Open/ }).first().click();
    await page.getByRole("button", { name: "Open from path…" }).click();
    const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
    await prompt.fill(MODEL);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/model/load") && r.ok(), { timeout: 60_000 }),
      prompt.press("Enter"),
    ]);
    await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
    await closePalette(page);
    await page.locator(".react-flow__controls-fitview").click();
    await settledView(page);

    // A model edit: a line typed into the code, a step once previewed.
    const undo = page.getByTestId("undo-button");
    await page.locator(".cm-content").click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.insertText("\n# typed before the re-fit\n");
    await expect(undo).toHaveAttribute("data-tip", /^Undo: /, { timeout: 30_000 });
    const editTitle = await undo.getAttribute("data-tip");
    await page.locator(".react-flow__pane").click({ position: { x: 300, y: 5 } });
    await page.locator(".react-flow__controls-fitview").click();
    const viewBeforeRefit = await settledView(page);

    // A taller panel: the graph re-fits.
    const line = (await page.getByTestId("bottom-panel-handle").boundingBox())!;
    const x = line.x + line.width * 0.25;
    const y = line.y + line.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 120, { steps: 4 });
    await page.mouse.move(x, y - 250, { steps: 4 });
    await page.mouse.up();
    const refitted = await settledView(page);
    expect(refitted).not.toEqual(viewBeforeRefit);
    await expect(undo).toHaveAttribute("data-tip", /^Undo re-fit/);

    await expect(page.getByTestId("redo-button")).toHaveAttribute("data-tip", "Nothing to redo");

    // ⌘Z: the view from before the re-fit; the edit is still there.
    await page.keyboard.press("ControlOrMeta+z");
    expect(await settledView(page)).toEqual(viewBeforeRefit);
    await expect(page.getByText(/Undid the re-fit/)).toBeVisible();
    await expect(page.locator(".cm-content")).toContainText("# typed before the re-fit");
    await expect(undo).toHaveAttribute("data-tip", editTitle!);
    await expect(page.getByTestId("redo-button")).toHaveAttribute("data-tip", /^Redo re-fit/);

    // The next ⌘Z: the edit, in its place in the order.
    await page.keyboard.press("ControlOrMeta+z");
    await expect(page.locator(".cm-content")).not.toContainText("# typed before the re-fit", { timeout: 30_000 });
  });

  // #533, found in the rc4 smoke test: typing, then resizing within a few
  // seconds (before the preview rebuilds the model). ⌘Z took back the typing
  // and left the re-fit; and once the preview landed, the re-fit could not be
  // undone at all. Undo goes back in time order: the re-fit, then the typing.
  for (const waitForPreview of [false, true]) {
    test(`a resize right after typing: ⌘Z undoes the re-fit, then the typing (${waitForPreview ? "preview landed" : "before the preview"})`, async ({ page }) => {
      test.setTimeout(180_000);
      const MODEL = scratchModel();
      await page.addInitScript(() => {
        localStorage.setItem("psyneuview_layout_code_visible", "true");
        localStorage.setItem("psyneuview_layout_bottom_visible", "true");
      });
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("/");
      await page.getByRole("button", { name: /Open/ }).first().click();
      await page.getByRole("button", { name: "Open from path…" }).click();
      const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
      await prompt.fill(MODEL);
      await Promise.all([
        page.waitForResponse((r) => r.url().includes("/api/model/load") && r.ok(), { timeout: 60_000 }),
        prompt.press("Enter"),
      ]);
      await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
      await closePalette(page);
      await page.locator(".react-flow__controls-fitview").click();
      const viewBefore = await settledView(page);

      // Type, and resize straight away, before the preview.
      const undo = page.getByTestId("undo-button");
      await page.locator(".cm-content").click();
      await page.keyboard.press("ControlOrMeta+End");
      await page.keyboard.insertText("\n# typed just before the resize\n");
      const line = (await page.getByTestId("bottom-panel-handle").boundingBox())!;
      const x = line.x + line.width * 0.25;
      const y = line.y + line.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y - 120, { steps: 3 });
      await page.mouse.move(x, y - 250, { steps: 3 });
      await page.mouse.up();
      const refitted = await settledView(page);
      expect(refitted).not.toEqual(viewBefore);
      if (waitForPreview) {
        // The preview's step lands after the re-fit: the re-fit is still the one to undo.
        await expect.poll(() => useHistoryDepth(page), { timeout: 30_000 }).toBeGreaterThan(0);
      }
      await expect(undo).toHaveAttribute("data-tip", /^Undo re-fit/);

      // ⌘Z: the re-fit; the typing stays.
      await page.keyboard.press("ControlOrMeta+z");
      expect(await settledView(page)).toEqual(viewBefore);
      await expect(page.getByText(/Undid the re-fit/)).toBeVisible();
      await expect(page.locator(".cm-content")).toContainText("# typed just before the resize");
      // ⌘Z again: the typing.
      await page.keyboard.press("ControlOrMeta+z");
      await expect(page.locator(".cm-content")).not.toContainText("# typed just before the resize", { timeout: 30_000 });
    });
  }
});

/** How many steps History holds past the first (the number beside ↩ ↪). */
async function useHistoryDepth(page: Page): Promise<number> {
  const t = await page.getByTestId("undo-button").locator("xpath=..").innerText();
  const n = parseInt(t.replace(/[^0-9]/g, ""), 10);
  return Number.isNaN(n) ? 0 : n;
}
