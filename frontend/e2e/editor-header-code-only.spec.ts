/**
 * The code editor header is about the code (#606, option B).
 *
 * - The cursor in words: "Line 12, col 4", and "12:4" in a narrow pane, in
 *   full on hover either way.
 * - Insert ▾ (it was + Snippet) puts code at the cursor; on a read-only model
 *   the header says "Read only" and Insert ▾ is disabled with the reason (B1:
 *   the insert used to go into a locked model).
 * - In a side file, ⌘Z undoes that file's text, not the model's history (B7).
 * - Element names and Side files are in the model card, not the header.
 *
 * Each test opens its own copy of a model in a temp dir.
 */
import { mutatingTest as test, expect, openModelCard } from "./test-base";
import type { Page } from "@playwright/test";
import { copyFileSync, mkdtempSync, readFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REF = path.resolve(HERE, "..", "..", "backend", "reference_models");
const STEM = "stroop_reference_basic";

function copyModel(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "editor-header-code-606-"));
  for (const f of [`${STEM}.py`, `${STEM}.pnlview.json`, `${STEM}.elements.yaml`]) {
    copyFileSync(path.join(REF, f), path.join(dir, f));
  }
  return path.join(dir, `${STEM}.py`);
}

async function open(page: Page, model: string, editorPx = 700) {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.addInitScript(
    (sizes) => localStorage.setItem("psyneuview_layout_outer_sizes", JSON.stringify(sizes)),
    [editorPx, 1600 - editorPx],
  );
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await prompt.press("Enter");
  await page
    .getByRole("button", { name: /^Skip$/ })
    .click({ timeout: 5000 })
    .catch(() => {});
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  return page.getByTestId("code-editor-header");
}

test.describe("code editor header, code only (#606)", { tag: "@ci" }, () => {
  test("the cursor in words, Insert ▾ inserts, and the side-file choices are in the model card", async ({ page }) => {
    test.setTimeout(120_000);
    const model = copyModel();
    const header = await open(page, model);

    const cursor = header.getByTestId("editor-cursor");
    await page.locator(".cm-content").first().click();
    await page.keyboard.press("ControlOrMeta+Home");
    await expect(cursor).toHaveText("Line 1, col 1");
    await expect(cursor).toHaveAttribute("data-tip", /^Line 1 of \d+, column 1$/);
    await page.keyboard.press("ArrowDown");
    await expect(cursor).toHaveText("Line 2, col 1");

    // Not in the header any more: the count, Element names and Side files.
    await expect(header.getByTestId("code-editor-side-file-count")).toHaveCount(0);
    await expect(header.getByTestId("sidecar-placement-button")).toHaveCount(0);
    // (The file picker still names each side file's role, "— Element names".)
    await expect(header.getByTestId("sidecar-variant-button").filter({ hasText: "Element names" })).toHaveCount(0);
    await expect(header).not.toContainText("sidecar");
    const card = await openModelCard(page);
    await expect(card.getByTestId("model-card-element-names").getByTestId("sidecar-variant-button")).toBeVisible();
    await expect(card.getByTestId("model-card-side-files").getByTestId("sidecar-placement-button")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);

    // Insert ▾ puts a piece of code at the cursor.
    const insert = header.getByTestId("snippet-menu-button");
    await expect(insert).toHaveText("Insert ▾");
    await expect(insert).toHaveAttribute("aria-haspopup", "menu");
    await expect(insert).toHaveAttribute("aria-disabled", "false");
    await page.locator(".cm-content").first().click();
    await page.keyboard.press("ControlOrMeta+End");
    await insert.click();
    const menu = page.getByTestId("snippet-menu");
    await expect(menu.getByRole("menuitem")).toHaveCount(9);
    await menu.getByRole("menuitem", { name: "DDM" }).click();
    await expect(menu).toHaveCount(0);
    await expect(page.locator(".cm-content").first()).toContainText("my_ddm = pnl.DDM(");
  });

  test("in a narrow pane the cursor reads 12:4, with the words on hover", async ({ page }) => {
    test.setTimeout(120_000);
    const header = await open(page, copyModel(), 300);
    await page.locator(".cm-content").first().click();
    await page.keyboard.press("ControlOrMeta+Home");
    const cursor = header.getByTestId("editor-cursor");
    await expect(cursor).toHaveText("1:1");
    await expect(cursor).toHaveAttribute("data-tip", /^Line 1 of \d+, column 1$/);
  });

  test("a read-only model says Read only, and Insert ▾ is disabled with the reason (B1)", async ({ page }) => {
    test.setTimeout(120_000);
    const model = copyModel();
    expect((await page.request.post("/api/model/edit-mode", { data: { file_path: model, mode: "viewOnly" } })).ok()).toBe(true);
    const before = readFileSync(model, "utf8");
    const header = await open(page, model);

    const readOnly = header.getByTestId("editor-read-only");
    await expect(readOnly).toHaveText("Read only", { timeout: 15_000 });
    await expect(readOnly).toHaveAttribute("data-tip", /the model is locked/);
    await expect(header.getByTestId("editor-unsaved-mark")).toHaveCount(0);

    const insert = header.getByTestId("snippet-menu-button");
    await expect(insert).toHaveAttribute("aria-disabled", "true");
    await expect(insert).toHaveAttribute("data-tip", "Can't insert code: the model is locked");
    // aria-disabled (so its tooltip shows): Playwright won't click it unforced.
    await insert.click({ force: true });
    await expect(page.getByTestId("snippet-menu")).toHaveCount(0);
    expect(readFileSync(model, "utf8")).toBe(before);
  });

  test("in a side file, ⌘Z undoes its text, not the model (B7)", async ({ page }) => {
    test.setTimeout(120_000);
    const model = copyModel();
    const header = await open(page, model);

    await header.locator("select[data-header-name]").selectOption("labels:Default");
    const side = page.locator(".pnv-side-file-editor .cm-content");
    await expect(side).toContainText("element_names", { timeout: 15_000 });
    const sideBefore = await side.textContent();
    await side.click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("\n# a note");
    await expect(side).toContainText("# a note");
    // CodeMirror may keep the new line and the words as two steps of its own.
    for (let i = 0; i < 3 && (await side.textContent()) !== sideBefore; i++) {
      await page.keyboard.press("ControlOrMeta+z");
    }
    await expect(side).not.toContainText("# a note");
    expect(await side.textContent()).toBe(sideBefore);

    // The model's code is as it was: nothing to save.
    await header.locator("select[data-header-name]").selectOption("source");
    await expect(header.getByTestId("editor-unsaved-mark")).toHaveAttribute("aria-hidden", "true");
  });
});
