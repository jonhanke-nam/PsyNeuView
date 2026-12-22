/**
 * The Inspector's model view (#865): with nothing selected, Components ▾
 * lists the compositions, mechanisms and projections with their counts; each
 * group folds and unfolds; a mechanism's name selects it on the graph. With
 * no learning and no controller, those two sections start folded, saying none.
 *
 * #984: the Components heading starts at the top of the tab, with the
 * − A + text-size control on its row at the right, not on a row of its own
 * above it; at the smallest and largest text, the control clears the title.
 */
import type { Page } from "@playwright/test";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { mutatingTest as test, expect, closePalette } from "./test-base";
import { openModel } from "./showGraphViews";

const MODEL = `import psyneulink as pnl

cue = pnl.TransferMechanism(name='CUE')
settle = pnl.TransferMechanism(name='SETTLE')
attend = pnl.TransferMechanism(name='ATTEND')
attention = pnl.Composition(name='Attention', pathways=[[settle, attend]])
response = pnl.TransferMechanism(name='RESPONSE')
task = pnl.Composition(name='Task', pathways=[[cue, attention, response]])
`;

const inspector = (page: Page) => page.getByTestId("panel-inspector");

/**
 * #984: the Components heading is at the top of the tab's content (its
 * padding only), and the text-size control is on the heading's row, right of
 * the title, without covering it.
 */
async function expectHeadingAtTop(page: Page) {
  const components = inspector(page).getByTestId("inspector-components");
  const heading = inspector(page).getByTestId("fold-components");
  const title = heading.getByText("Components", { exact: true });
  const control = inspector(page).getByTestId("inspector-text-size");
  // The tab's scrolling content: the box the heading's section is laid out in.
  const content = components.locator("xpath=../..");
  const [c, h, t, k] = await Promise.all([content, heading, title, control].map((l) => l.boundingBox()));
  const pad = await content.evaluate((el) => parseFloat(getComputedStyle(el).paddingTop));
  expect(h!.y - c!.y, "the Components heading's top, below the content's top").toBeLessThanOrEqual(pad + 3);
  // On the heading's row: their middles within a few pixels.
  expect(Math.abs(k!.y + k!.height / 2 - (h!.y + h!.height / 2)), "the control on the heading's row").toBeLessThanOrEqual(4);
  expect(k!.x, "the control clear of the title").toBeGreaterThan(t!.x + t!.width);
}

test.use({ viewport: { width: 1600, height: 1000 } });

test("Components lists, folds and selects; empty Learning and Controller start folded @ci", async ({ page }) => {
  test.setTimeout(180_000);
  const file = path.join(mkdtempSync(path.join(tmpdir(), "components-865-")), "model.py");
  writeFileSync(file, MODEL);
  await page.goto("/");
  await openModel(page, file);
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 2000 }).catch(() => {});
  await closePalette(page);
  await page.getByTestId("tab-inspector").click();

  const components = inspector(page).getByTestId("inspector-components");
  await expect(components).toBeVisible({ timeout: 60_000 });
  await expectHeadingAtTop(page);
  // At the smallest and the largest text too (80%, 150%).
  for (let i = 0; i < 2; i++) await page.getByTestId("inspector-text-size-smaller").click();
  await expect(inspector(page).getByTestId("inspector-text-size")).toHaveAttribute("data-scale", "80");
  await expectHeadingAtTop(page);
  for (let i = 0; i < 7; i++) await page.getByTestId("inspector-text-size-larger").click();
  await expect(inspector(page).getByTestId("inspector-text-size")).toHaveAttribute("data-scale", "150");
  await expectHeadingAtTop(page);
  await page.getByTestId("inspector-text-size-reset").click();
  await expect(inspector(page).getByTestId("fold-components.compositions")).toHaveText("Compositions (2)");
  await expect(inspector(page).getByTestId("fold-components.mechanisms")).toHaveText("Mechanisms (4)");
  await expect(inspector(page).getByTestId("fold-components.projections")).toHaveText("Projections (3)");
  await expect(components.getByTestId("components-composition").first()).toContainText("Task");
  await expect(components.getByTestId("components-composition").nth(1)).toContainText("Attention");
  await expect(components.getByTestId("components-projection").first()).toContainText("CUE → SETTLE");

  // Each group has something in it, so each starts open.
  for (const g of ["compositions", "mechanisms", "projections"]) {
    await expect(inspector(page).getByTestId(`fold-components.${g}`)).toHaveAttribute("aria-expanded", "true");
  }

  // A group folds and unfolds, by click and from the keyboard.
  const mechs = inspector(page).getByTestId("fold-components.mechanisms");
  const firstMech = components.getByTestId("components-mechanism").first();
  await expect(mechs).toHaveAttribute("aria-expanded", "true");
  await mechs.click();
  await expect(mechs).toHaveAttribute("aria-expanded", "false");
  await expect(firstMech).toBeHidden();
  await mechs.focus();
  await page.keyboard.press("Enter");
  await expect(mechs).toHaveAttribute("aria-expanded", "true");
  await expect(firstMech).toBeVisible();

  // No learning, no controller: folded, and their headers say so.
  for (const s of ["learning", "controller"]) {
    await expect(inspector(page).getByTestId(`fold-${s}`)).toHaveAttribute("aria-expanded", "false");
    await expect(inspector(page).getByTestId(`fold-${s}-note`)).toHaveText("none");
  }
  // Scheduling starts open.
  await expect(inspector(page).getByTestId("schedule-overview").locator("summary").first()).toHaveAttribute("aria-expanded", "true");

  // A mechanism's name selects it on the graph: the Inspector shows it.
  await components.getByTestId("components-mechanism").filter({ hasText: /^SETTLE/ }).getByTestId("components-part").click();
  await expect(inspector(page).getByTestId("inspector-name")).toHaveText("SETTLE");
  await expect(components).toBeHidden();
});

test("an empty Components group starts folded; the others open @ci", async ({ page }) => {
  test.setTimeout(180_000);
  const file = path.join(mkdtempSync(path.join(tmpdir(), "components-865-")), "model.py");
  writeFileSync(file, "import psyneulink as pnl\n\nlone = pnl.TransferMechanism(name='LONE')\ncomp = pnl.Composition(name='Solo', pathways=[[lone]])\n");
  await page.goto("/");
  await openModel(page, file);
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 2000 }).catch(() => {});
  await closePalette(page);
  await page.getByTestId("tab-inspector").click();

  const projections = inspector(page).getByTestId("fold-components.projections");
  await expect(projections).toHaveText("Projections (0)", { timeout: 60_000 });
  await expect(projections).toHaveAttribute("aria-expanded", "false");
  await expect(inspector(page).getByTestId("fold-components.mechanisms")).toHaveAttribute("aria-expanded", "true");
  await expect(inspector(page).getByTestId("fold-components.compositions")).toHaveAttribute("aria-expanded", "true");
  // The user's own choice wins: unfolded, it stays open.
  await projections.click();
  await expect(projections).toHaveAttribute("aria-expanded", "true");
});
