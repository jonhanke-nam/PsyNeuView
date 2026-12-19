/**
 * The code editor header fits its pane at any width (#606 B16, B9).
 *
 * B16: at an editor pane of about 810 px the header kept its one-row form
 * though the row didn't fit. The file picker shrank to "my_model.p▾",
 * "Element names:" wrapped, and the cursor text drew over the Files: picker.
 * B9: at about 210 px the Files: and Layout: menus were cut off at the pane's
 * edge. A clipped menu keeps its full bounding box, so that is hit-tested:
 * the menu must be what is really on screen at its far corners.
 *
 * Since option B (#606) the header is about the code: the file picker, the
 * cursor, − A +, Insert ▾ and the sync status. Element names and Side files
 * are in the model card. The model is copied into a temp dir with its two
 * side files, so the header shows the file picker.
 */
import { readOnlyTest as test, expect } from "./test-base";
import type { Page } from "@playwright/test";
import { mkdtempSync, copyFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REF = path.resolve(HERE, "..", "..", "backend", "reference_models");
const STEM = "stroop_reference_basic";
const WINDOW = { width: 1800, height: 900 };

async function openWithEditorWidth(page: Page, editorPx: number) {
  const dir = mkdtempSync(path.join(tmpdir(), "editor-header-606-"));
  for (const f of [`${STEM}.py`, `${STEM}.pnlview.json`, `${STEM}.elements.yaml`]) {
    copyFileSync(path.join(REF, f), path.join(dir, f));
  }
  await page.setViewportSize(WINDOW);
  // The stored split is a proportion; in pixels it is the editor's width here.
  await page.addInitScript(
    (sizes) => localStorage.setItem("psyneuview_layout_outer_sizes", JSON.stringify(sizes)),
    [editorPx, WINDOW.width - editorPx],
  );
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(path.join(dir, `${STEM}.py`));
  await prompt.press("Enter");
  await page
    .getByRole("button", { name: /^Skip$/ })
    .click({ timeout: 5000 })
    .catch(() => {});
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  const header = page.getByTestId("code-editor-header");
  await expect(header.locator("select[data-header-name]")).toBeVisible({ timeout: 15_000 });
  await expect(header.getByTestId("editor-cursor")).toBeVisible();
  // Element names and Side files are not in the header (#606 option B).
  await expect(header.getByTestId("sidecar-placement-button")).toHaveCount(0);
  const pane = (await page.getByTestId("code-editor-pane").boundingBox())!;
  expect(Math.abs(pane.width - editorPx)).toBeLessThan(40);
}

/** What is wrong with the header's layout, as plain sentences; empty when it fits. */
function headerProblems(page: Page, checkName = true) {
  return page.getByTestId("code-editor-header").evaluate((header, checkName) => {
    const problems: string[] = [];
    const visible = (r: DOMRect) => r.width > 0 && r.height > 0;
    // Each control's extent: its own box and everything drawn inside it, so
    // text running out of a shrunken box counts as where it is drawn.
    const extent = (el: Element) => {
      const rs = [el, ...el.querySelectorAll("*")].map((e) => e.getBoundingClientRect()).filter(visible);
      if (!rs.length) return null;
      return {
        left: Math.min(...rs.map((r) => r.left)),
        right: Math.max(...rs.map((r) => r.right)),
        top: Math.min(...rs.map((r) => r.top)),
        bottom: Math.max(...rs.map((r) => r.bottom)),
      };
    };
    const name = (el: Element) => (el.textContent || el.tagName).trim().slice(0, 40);
    // The controls in each row, leaves of the layout's flex boxes.
    const controls: Element[] = [];
    const collect = (box: Element) => {
      for (const child of box.children) {
        const d = getComputedStyle(child).display;
        if (d === "flex" && child.children.length > 1 && !child.matches("button, [data-testid]")) collect(child);
        else controls.push(child);
      }
    };
    for (const row of header.children) collect(row);
    const boxes = controls.map((el) => ({ el, box: extent(el) })).filter((c) => c.box);
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i].box!;
        const b = boxes[j].box!;
        const overlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const vOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (overlap > 0.5 && vOverlap > 0.5) {
          problems.push(`"${name(boxes[i].el)}" overlaps "${name(boxes[j].el)}"`);
        }
      }
    }
    // Picker labels on one line: every text fragment in a picker starts at one top.
    for (const button of header.querySelectorAll('[data-testid="sidecar-variant-button"], [data-testid="sidecar-placement-button"]')) {
      const range = document.createRange();
      range.selectNodeContents(button);
      const tops = [...range.getClientRects()].filter(visible).map((r) => Math.round(r.top));
      if (Math.max(...tops) - Math.min(...tops) > 2) problems.push(`"${name(button)}" wraps`);
    }
    // The file name is readable: the picker is as wide as its name, its
    // padding, its border and the arrow (about 21 px; 18 allows slack).
    const select = header.querySelector<HTMLSelectElement>("select[data-header-name]");
    if (select && checkName) {
      const cs = getComputedStyle(select);
      const ctx = document.createElement("canvas").getContext("2d")!;
      ctx.font = cs.font;
      const text = select.selectedOptions[0]?.text ?? "";
      const need =
        ctx.measureText(text).width +
        parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) +
        parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth) + 18;
      const have = select.getBoundingClientRect().width;
      if (have + 1 < need) problems.push(`the file picker is ${Math.round(have)} px, too narrow for "${text}" (${Math.round(need)} px)`);
    }
    return problems;
  }, checkName);
}

/** Whether the menu is really drawn (not clipped or covered) near each of its corners, and inside the window. */
async function menuWhollyShown(page: Page, testId: string) {
  const menu = page.getByTestId(testId);
  await expect(menu).toBeVisible();
  return menu.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const inside = r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight;
    const corners = [
      [r.left + 6, r.top + 6],
      [r.right - 6, r.top + 6],
      [r.left + 6, r.bottom - 6],
      [r.right - 6, r.bottom - 6],
    ];
    const hidden = corners.filter(([x, y]) => !document.elementFromPoint(x, y)?.closest(`[data-testid="${el.dataset.testid}"]`));
    return { inside, hidden: hidden.map(([x, y]) => `${Math.round(x)},${Math.round(y)}`) };
  });
}

test.describe("Code editor header fits its pane (#606)", { tag: "@ci" }, () => {
  for (const width of [1400, 810]) {
    test(`at a ${width} px editor pane no header control overlaps another and the file name is readable`, async ({ page }) => {
      await openWithEditorWidth(page, width);
      // The fold is decided by observers; give them a moment to settle.
      await expect.poll(() => headerProblems(page), { timeout: 5000 }).toEqual([]);
    });
  }

  // At the default 360 px pane a long file name gives way first (#111), by
  // design; nothing overlaps, and the cursor reads 12:4.
  test("at a 360 px editor pane no header control overlaps another", async ({ page }) => {
    await openWithEditorWidth(page, 360);
    await expect.poll(() => headerProblems(page, false), { timeout: 5000 }).toEqual([]);
    await expect(page.getByTestId("editor-cursor")).toHaveText(/^\d+:\d+$/);
  });

  test("at a 210 px editor pane the header's menus are wholly shown (B9)", async ({ page }) => {
    await openWithEditorWidth(page, 210);
    const header = page.getByTestId("code-editor-header");

    // Insert ▾ is drawn outside the pane too.
    await header.getByTestId("snippet-menu-button").click();
    expect(await menuWhollyShown(page, "snippet-menu")).toEqual({ inside: true, hidden: [] });
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("snippet-menu")).toBeHidden();

    // The saved-layout menu, while it is still in the header (#607 moves it
    // to the graph toolbar's Custom ▾).
    const layouts = header.getByTestId("sidecar-variant-button");
    if (await layouts.count()) {
      await layouts.first().click();
      expect(await menuWhollyShown(page, "sidecar-variant-menu")).toEqual({ inside: true, hidden: [] });
      // A click inside the menu does not close it (it is drawn outside its picker now).
      await page.getByTestId("sidecar-variant-menu").click({ position: { x: 4, y: 4 } });
      await expect(page.getByTestId("sidecar-variant-menu")).toBeVisible();
    }
  });
});
