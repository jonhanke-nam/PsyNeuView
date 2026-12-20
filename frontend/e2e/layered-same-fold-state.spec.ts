/**
 * The same fold state is laid out the same whichever way it was reached (#488).
 *
 * On EGO in Auto Layered, folding EM from the flattened view, then unfolding
 * and folding it again, put every node somewhere else: STATE at x = 365 one
 * way and x = 1053 the other, and the same from the PyTorch view. Open, EM is
 * a frame called "EM"; folded, a node called "EM". Folding it again, the
 * layout read the size of the open frame, still on the page, for the folded
 * node, and the check once the graph was drawn still saw the frame, so the
 * layout depended on the graph before, not only on the model, the view and
 * what is folded.
 *
 * Here EM is folded from the flattened view and from the PyTorch view, and
 * again after an unfold, and each time every node must be where a fresh open
 * of EGO in the nested view (EM folded, Auto) puts it, with the same size.
 */
import { mutatingTest as test, expect, closePalette, layoutStyleControl, layoutToggle } from "./test-base";
import type { Page } from "@playwright/test";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MODELS = path.resolve(__dirname, "..", "..", "backend", "reference_models");
const EGO = path.join(MODELS, "Giallanza2024_ego_study2.py");
const STROOP = path.join(MODELS, "stroop_reference_basic.py");

test.use({ viewport: { width: 1600, height: 1000 } });

const canvas = (page: Page) => page.getByTestId("graph-canvas");
const viewSelect = (page: Page) =>
  page.locator("select").filter({ has: page.locator("option", { hasText: "Nested (all compositions)" }) }).first();
const layoutSelect = (page: Page) => layoutStyleControl(page);
const loaded = (page: Page) =>
  page.waitForResponse((r) => r.url().includes("/api/model/load") && r.request().method() === "POST", {
    timeout: 60_000,
  });
const emFolded = (page: Page) => canvas(page).locator('.react-flow__node-mechanismNode[data-id="EM"]');

async function openPath(page: Page, file: string) {
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await Promise.all([loaded(page), prompt.press("Enter")]);
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 3000 }).catch(() => {});
  await expect(canvas(page).locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
}

/** Every node's place and size, in the graph's own units (not the screen's). */
async function positions(page: Page) {
  return canvas(page)
    .locator(".react-flow__node")
    .evaluateAll((els) =>
      Object.fromEntries(
        els
          .map((el) => {
            const m = /translate\(\s*(-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec((el as HTMLElement).style.transform);
            const box = el as HTMLElement;
            return [
              box.dataset.id ?? "",
              m ? [Math.round(+m[1]), Math.round(+m[2]), box.offsetWidth, box.offsetHeight] : null,
            ] as const;
          })
          .sort(([a], [b]) => a.localeCompare(b)),
      ),
    );
}

/** Read the positions until two reads a moment apart agree. */
async function settledPositions(page: Page) {
  await expect(page.getByTestId("busy-wheel")).toHaveCount(0, { timeout: 60_000 }).catch(() => {});
  let last = JSON.stringify(await positions(page));
  for (let i = 0; i < 25; i++) {
    await page.waitForTimeout(300);
    const now = JSON.stringify(await positions(page));
    if (now === last) break;
    last = now;
  }
  return JSON.parse(last) as Record<string, number[] | null>;
}

/** Press a frame button and wait for the rebuild's load. */
async function press(page: Page, label: string) {
  const button = canvas(page).getByRole("button", { name: label, exact: true }).first();
  await expect(button).toBeVisible({ timeout: 30_000 });
  await Promise.all([loaded(page), button.click()]);
}

async function chooseView(page: Page, which: "nested" | "flat" | "pytorch") {
  const view = viewSelect(page);
  const value = await view.evaluate((el, which) => {
    const opts = [...(el as HTMLSelectElement).options];
    if (which === "flat") return "__flat__";
    if (which === "pytorch") return opts.find((o) => /PyTorch/.test(o.text) && !o.disabled)?.value;
    return opts.find((o) => o.value !== "__flat__" && !/PyTorch/.test(o.text))?.value;
  }, which);
  expect(value, `EGO has a ${which} view`).toBeTruthy();
  if ((await view.inputValue()) !== value) await Promise.all([loaded(page), view.selectOption(value!)]);
  await expect(view).toHaveValue(value!);
}

async function layered(page: Page) {
  const layout = layoutSelect(page);
  if ((await layout.inputValue()) !== "layered") await layout.selectOption("layered");
  await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-style", "layered");
}

/** EGO opened afresh in the nested view, Auto Layered: EM folded, as it opens (#395). */
async function freshNestedFolded(page: Page) {
  await openPath(page, EGO);
  await layered(page);
  await chooseView(page, "nested");
  // Open another model and then EGO again, so this is EGO's first draw in
  // the nested view.
  await openPath(page, STROOP);
  await openPath(page, EGO);
  await expect(emFolded(page)).toBeVisible({ timeout: 60_000 });
  // EGO's nested view has a saved Custom layout, which a fresh open shows.
  const toggle = layoutToggle(page);
  if ((await page.getByTestId("layout-switch").getAttribute("data-mode")) === "custom") await Promise.all([loaded(page), toggle.click()]);
  await expect(page.getByTestId("layout-switch")).toHaveAttribute("data-mode", "auto");
  return settledPositions(page);
}

test.describe("Auto Layered: the same fold state, the same layout (#488)", { tag: "@ci" }, () => {
  test.setTimeout(300_000);

  for (const from of ["flat", "pytorch"] as const) {
    test(`EM folded from the ${from === "flat" ? "flattened" : "PyTorch"} view, and again after an unfold, is laid out as a fresh open`, async ({ page }) => {
      await page.goto("/");
      await closePalette(page);
      const fresh = await freshNestedFolded(page);
      expect(Object.keys(fresh).length).toBeGreaterThan(5);
      expect(Object.values(fresh).every(Boolean)).toBe(true);

      await chooseView(page, from);
      await expect(emFolded(page)).toHaveCount(0);
      await settledPositions(page);
      await press(page, "Collapse composition EM");
      await expect(emFolded(page)).toBeVisible();
      const foldedFromView = await settledPositions(page);

      await press(page, "Expand composition EM");
      await expect(emFolded(page)).toHaveCount(0);
      await settledPositions(page);
      await press(page, "Collapse composition EM");
      await expect(emFolded(page)).toBeVisible();
      const foldedAgain = await settledPositions(page);

      expect(foldedAgain, `folded again after an unfold, as folded from the ${from} view`).toEqual(foldedFromView);
      expect(foldedFromView, `folded from the ${from} view, as a fresh open`).toEqual(fresh);
    });
  }
});
