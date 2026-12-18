/**
 * The Inspector's model view (#865): with nothing selected, Components ▾
 * lists the compositions, mechanisms and projections with their counts; each
 * group folds and unfolds; a mechanism's name selects it on the graph. With
 * no learning and no controller, those two sections start folded, saying none.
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
