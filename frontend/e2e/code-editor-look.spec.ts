/**
 * The code editor's text area (#612).
 *
 *  - Code colors: Classic (default) draws comments brown and docstrings in
 *    the strings' red, as CodeMirror always did; Calm makes comments gray
 *    and docstrings green and italic.
 *  - Wrapped lines: Start at the left edge (default), Indent them (the
 *    wrapped rows sit four characters in), Don't wrap (one row, scrolling
 *    sideways).
 *  - While stepping Stroop, the firing node's code is marked in the step
 *    blue, and the mark goes when the trace is cleared.
 *  - Typing in a read-only model says why (the #767 box), and ⌘F on a
 *    read-only model offers no Replace; its buttons are at least 24 px.
 *  - The text area has a spoken name, "Model code" (B5).
 */
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import type { Locator, Page } from "@playwright/test";
import { mutatingTest as test, expect, closePalette, fitGraph, openExecution } from "./test-base";
import { fixturePath } from "./fixtures";
import { openModelFromPath } from "./pnl-install";
import { readOnlyBox } from "./readOnlyBox";

const LONG_COMMENT = "# " + "a long comment that goes on and on past the edge of the code editor ".repeat(4).trim();
const DOCSTRING = '"""A model for seeing how the code editor draws its text."""';

/** A copy of a small fixture with a docstring and a long comment line. */
function lookModel(): string {
  const lines = readFileSync(fixturePath("two_mech_projection"), "utf8").split("\n");
  const at = lines.findIndex((l) => l.startsWith("import psyneulink"));
  lines.splice(at + 1, 0, "", DOCSTRING, "", LONG_COMMENT);
  const file = path.join(mkdtempSync(path.join(tmpdir(), "look612-")), "look_model.py");
  writeFileSync(file, lines.join("\n"));
  return file;
}

const content = (page: Page) => page.locator(".cm-content");
const lineWith = (page: Page, text: string) => page.locator(".cm-line", { hasText: text }).first();

async function setSetting(page: Page, control: string, value: string) {
  await page.getByTestId("settings-button").click();
  await page.getByTestId("settings-section-appearance").click();
  await page.getByTestId(control).selectOption(value);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-panel")).toHaveCount(0);
}

/** The color and style of the innermost element holding the text's first character. */
async function textLook(line: Locator, text: string): Promise<{ color: string; fontStyle: string }> {
  return line.evaluate((el, t) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode())) {
      if ((node.textContent ?? "").includes(t.slice(0, 3))) {
        const s = getComputedStyle(node.parentElement!);
        return { color: s.color, fontStyle: s.fontStyle };
      }
    }
    return { color: "", fontStyle: "" };
  }, text);
}

/** Where each row of a wrapped line starts: the left edge of its first text box, per row. */
async function rowStarts(line: Locator): Promise<number[]> {
  return line.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rows = new Map<number, number>();
    for (const r of Array.from(range.getClientRects())) {
      if (r.width === 0) continue;
      const top = Math.round(r.top);
      rows.set(top, Math.min(rows.get(top) ?? Infinity, r.left));
    }
    return [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([, left]) => left);
  });
}

test.describe("the code editor's text area (#612)", { tag: "@ci" }, () => {
  test("Code colors: Classic by default, Calm makes comments gray and docstrings green", async ({ page }) => {
    test.setTimeout(120_000);
    await openModelFromPath(page, lookModel());
    await expect(content(page)).toHaveAttribute("aria-label", "Model code");
    const comment = lineWith(page, "# PsyNeuLink Model File");
    const doc = lineWith(page, DOCSTRING);

    // Classic: CodeMirror's colors, as before.
    await expect.poll(() => textLook(comment, "# PsyNeuLink")).toEqual({ color: "rgb(153, 68, 0)", fontStyle: "normal" });
    await expect.poll(() => textLook(doc, DOCSTRING)).toEqual({ color: "rgb(170, 17, 17)", fontStyle: "normal" });
    await expect(page.locator(".pnv-code-docstring")).toHaveCount(1);

    await setSetting(page, "setting-code-colors", "calm");
    await expect.poll(() => textLook(comment, "# PsyNeuLink")).toEqual({ color: "rgb(106, 115, 125)", fontStyle: "normal" });
    await expect.poll(() => textLook(doc, DOCSTRING)).toEqual({ color: "rgb(60, 110, 71)", fontStyle: "italic" });

    // Remembered.
    await page.reload();
    await expect(page.getByTestId("code-editor-header")).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => page.evaluate(() => localStorage.getItem("psyneuview.editor.codeColors"))).toBe("calm");
  });

  test("Wrapped lines: from the left edge, indented, or not wrapped", async ({ page }) => {
    test.setTimeout(120_000);
    await openModelFromPath(page, lookModel());
    const long = lineWith(page, LONG_COMMENT.slice(0, 40));

    // Default: wrapped, every row from the same left edge.
    await expect.poll(async () => (await rowStarts(long)).length).toBeGreaterThan(1);
    let rows = await rowStarts(long);
    expect(Math.abs(rows[1] - rows[0]), "the wrapped row starts where the line does").toBeLessThanOrEqual(1);

    // Indent them: the wrapped rows sit about four characters in.
    await setSetting(page, "setting-code-wrapped-lines", "indent");
    await expect.poll(async () => {
      const r = await rowStarts(long);
      return r.length > 1 ? r[1] - r[0] : 0;
    }).toBeGreaterThan(20);
    rows = await rowStarts(long);
    const ch = await long.evaluate((el) => {
      const probe = document.createElement("span");
      probe.textContent = "0000000000";
      el.appendChild(probe);
      const w = probe.getBoundingClientRect().width / 10;
      probe.remove();
      return w;
    });
    expect(rows[1] - rows[0]).toBeGreaterThan(3.5 * ch);
    expect(rows[1] - rows[0]).toBeLessThan(4.5 * ch);
    for (const r of rows.slice(2)) expect(Math.abs(r - rows[1])).toBeLessThanOrEqual(1);

    // Don't wrap: one row, and the editor scrolls sideways.
    await setSetting(page, "setting-code-wrapped-lines", "none");
    await expect.poll(async () => (await rowStarts(long)).length).toBe(1);
    const scroller = page.locator(".cm-scroller").first();
    expect(await scroller.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  });

  test("stepping Stroop marks the firing node's code in the step blue", async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto("/");
    await page.getByTestId("open-menu").click();
    await page.getByTestId("file-menu-open").click();
    await page.getByText("Stroop").first().click();
    await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
    await closePalette(page);
    await fitGraph(page);
    await openExecution(page);
    await expect(page.locator(".pnv-step-line")).toHaveCount(0);
    await page.getByTestId("execution-run").click();
    await expect(page.getByTestId("run-trial-card-1")).toBeVisible({ timeout: 60_000 });
    // A run shows its finished results; Step through starts stepping (#611).
    await page.getByTestId("run-step-through").click();

    const ring = await page.evaluate(() => {
      const probe = document.createElement("div");
      probe.style.color = "var(--pnv-step-active-ring)";
      document.body.appendChild(probe);
      const c = getComputedStyle(probe).color;
      probe.remove();
      return c;
    });
    for (let i = 0; i < 3; i++) {
      await page.getByTestId("trace-next-step").click();
      const active = page.locator('.react-flow__node:has([data-step-active="true"])');
      await expect(active.first()).toBeVisible();
      await expect(page.locator(".pnv-step-line").first()).toBeVisible();
      await expect(page.locator(".pnv-step-line").first()).toHaveCSS("border-left-color", ring);
      // The marked lines are the declarations of what fires: one of them
      // names a node the graph marks. (Its name from its id: the node's text
      // runs its name into its badge and its value's labels, #609.)
      const names = await active.evaluateAll((ns) => ns.map((n) => (n.getAttribute("data-id") ?? "").toLowerCase()));
      const words = names.flatMap((n) => n.match(/[a-z_][a-z0-9_]{3,}/g) ?? []);
      const marked = (await page.locator(".pnv-step-line").allTextContents()).join("\n").toLowerCase();
      expect(words.some((w) => marked.includes(`${w} =`)), `step ${i + 1}: ${words} in ${marked}`).toBe(true);
    }
    // Stepping keeps the keys where they were: the code isn't focused.
    await expect(content(page)).not.toBeFocused();

    await page.getByTestId("trace-stop").click(); // "Stop stepping" (#609)
    await expect(page.locator(".pnv-step-line")).toHaveCount(0);
  });

  test("a read-only model says why on a key press, and its Find has no Replace", async ({ page }) => {
    test.setTimeout(120_000);
    const model = lookModel();
    const resp = await page.request.post("/api/model/edit-mode", { data: { file_path: model, mode: "viewOnly" } });
    expect(resp.ok()).toBe(true);
    await openModelFromPath(page, model);
    await expect(content(page)).toHaveAttribute("aria-readonly", "true");

    await page.locator(".cm-line").nth(3).click();
    await page.keyboard.press("ControlOrMeta+f");
    const panel = page.locator(".cm-search");
    await expect(panel).toBeVisible();
    await expect(panel.locator("[name=replace], [name=replaceAll]")).toHaveCount(0);
    await expect(panel.getByRole("button", { name: "Next" })).toBeVisible();
    for (const b of await panel.locator("button").all()) {
      const box = (await b.boundingBox())!;
      expect(box.height, `${await b.textContent()} is at least 24 px tall`).toBeGreaterThanOrEqual(24);
    }
    const close = panel.locator("[name=close]");
    const closeBox = (await close.boundingBox())!;
    expect(closeBox.width).toBeGreaterThanOrEqual(24);
    await expect(close).toHaveAttribute("data-tip", /Close/);
    await close.click();
    await expect(panel).toHaveCount(0);

    await page.locator(".cm-line").nth(3).click();
    await page.keyboard.type("x");
    await expect(readOnlyBox(page)).toBeVisible();
    await expect(page.getByTestId("read-only-announcement")).toContainText("This model is read only.");
    // One box, however many keys.
    await page.keyboard.type("yz");
    await expect(readOnlyBox(page)).toHaveCount(1);
  });
});
