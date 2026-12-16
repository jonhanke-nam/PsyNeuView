/**
 * Conditions in the Components panel (#770, step C): the fifth category, from
 * the PsyNeuLink in use. One is put on the node that waits by a click, a drag
 * or the keyboard, and then asks which node it goes by, answered on the graph
 * or from the list. Everywhere it can't go says why, and what can be done
 * instead. What it writes, and the questions about several on one node, are
 * schedule-in-inspector.spec.ts's.
 */
import type { Page } from "@playwright/test";
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { mutatingTest as test, expect, canvasNode, fitGraph } from "./test-base";
import { openModel, viewSelect } from "./showGraphViews";

const MODEL = `import psyneulink as pnl

A = pnl.TransferMechanism(name='A')
B = pnl.TransferMechanism(name='B')
C = pnl.TransferMechanism(name='C')
comp = pnl.Composition(name='comp', pathways=[[A, B]])
comp.add_node(C)
`;
const NESTED = `import psyneulink as pnl

cue = pnl.TransferMechanism(name='CUE')
settle = pnl.TransferMechanism(name='SETTLE')
attend = pnl.TransferMechanism(name='ATTEND')
attention = pnl.Composition(name='Attention', pathways=[[settle, attend]])
response = pnl.TransferMechanism(name='RESPONSE')
task = pnl.Composition(name='Task', pathways=[[cue, attention, response]])
`;

const palette = (page: Page) => page.getByTestId("palette-sidebar");
const row = (page: Page, type: string) => palette(page).locator(`[data-testid="palette-item"][data-type="${type}"]`).first();
const find = async (page: Page, type: string) => {
  await page.getByPlaceholder("Search components…").fill(type);
  await expect(row(page, type)).toBeVisible();
};
const pick = async (page: Page, type: string) => {
  await find(page, type);
  await row(page, type).click();
};
const hint = (page: Page) => page.getByTestId("place-component-hint");
const placer = (page: Page) => page.getByTestId("condition-placer");
const addIt = (page: Page) => placer(page).getByTestId("condition-form-save").click();
const instead = (page: Page) => page.getByTestId("condition-instead");
const onDisk = (file: string) => expect.poll(() => readFileSync(file, "utf8"), { timeout: 30_000 });

async function open(page: Page, source: string) {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "conditions770-")), "model.py");
  writeFileSync(file, source);
  await page.addInitScript(() => localStorage.setItem("psyneuview.components.start", "open"));
  await page.goto("/");
  await openModel(page, file);
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 2000 }).catch(() => {});
  await fitGraph(page);
  return file;
}
/** A point of the canvas with nothing on it. */
async function empty(page: Page) {
  const pane = (await page.locator(".react-flow__pane").boundingBox())!;
  return { x: pane.x + 30, y: pane.y + pane.height / 2 };
}
/** The middle of the arrow from A to B, as drawn. */
const arrowMiddle = (page: Page) =>
  page.locator(".react-flow__edge-path, .react-flow__edge path").first().evaluate((el) => {
    const p = el as SVGPathElement;
    const at = p.getPointAtLength(p.getTotalLength() / 2), m = p.getScreenCTM()!;
    return { x: at.x * m.a + at.y * m.c + m.e, y: at.x * m.b + at.y * m.d + m.f };
  });

test.use({ viewport: { width: 1600, height: 1000 } });
test.describe.configure({ timeout: 300_000 });

test("the category is last, in plain words, and found by either name @ci", async ({ page }) => {
  await open(page, MODEL);
  await expect(palette(page).getByText("Conditions", { exact: true })).toBeVisible();
  await page.getByPlaceholder("Search components…").fill("after it has run n");
  await expect(row(page, "AfterNCalls")).toContainText("After it has run N times");
  await expect(row(page, "AfterNCalls")).toContainText("AfterNCalls");
  await find(page, "EveryNCalls");
});

test("clicked: the node that waits, then the node it waits for, on the graph or from the list @ci", async ({ page }) => {
  const file = await open(page, MODEL);
  await pick(page, "AfterNCalls");
  await expect(hint(page)).toContainText("Click the node that waits");
  await expect(canvasNode(page, "B").locator('[data-function-target="valid"]')).toBeVisible();
  await canvasNode(page, "B").click();
  // It opens clear of the nodes: they are what it asks for.
  const box = (await placer(page).boundingBox())!;
  for (const name of ["A", "B", "C"]) {
    const n = (await canvasNode(page, name).boundingBox())!;
    const apart = n.x + n.width <= box.x || box.x + box.width <= n.x || n.y + n.height <= box.y || box.y + box.height <= n.y;
    expect(apart, `${name} is not covered`).toBe(true);
  }
  await expect(placer(page)).toContainText("After which node should B run?");
  // The nodes it can name light up; B itself doesn't.
  await expect(canvasNode(page, "C").locator('[data-function-target="valid"]')).toBeVisible();
  await expect(canvasNode(page, "B").locator("[data-function-target]")).toHaveCount(0);
  await canvasNode(page, "C").click();
  await expect(placer(page).getByTestId("condition-dependency")).toHaveValue("C");
  await placer(page).getByTestId("condition-n").fill("3");
  await addIt(page);
  await onDisk(file).toContain("comp.scheduler.add_condition(B, pnl.AfterNCalls(C, 3))");
  await expect(placer(page)).toHaveCount(0);

  // Still picked up: another node, with the list. One Undo takes back one.
  await expect(hint(page)).toBeVisible();
  await canvasNode(page, "C").click();
  await placer(page).getByTestId("condition-dependency").selectOption("A");
  await addIt(page);
  await onDisk(file).toContain("add_condition(C, pnl.AfterNCalls(A, ");
  // Escape: the question first, then placing.
  await canvasNode(page, "A").click();
  await expect(placer(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(placer(page)).toHaveCount(0);
  await expect(hint(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(hint(page)).toHaveCount(0);
  await page.getByTestId("undo-button").click();
  // In the editor and on the graph; saving is the user's, or autosave's.
  await expect(page.getByTestId("schedule-mark")).toHaveCount(1);
  await expect(page.locator(".cm-content")).toContainText("add_condition(B, pnl.AfterNCalls(C, 3))");
  await expect(page.locator(".cm-content")).not.toContainText("add_condition(C, ");
});

test("dragged onto its node; one that needs nothing is there at once; a second asks @ci", async ({ page }) => {
  const file = await open(page, MODEL);
  await find(page, "AtTrialStart");
  await row(page, "AtTrialStart").dragTo(canvasNode(page, "B"));
  await onDisk(file).toContain("comp.scheduler.add_condition(B, pnl.AtTrialStart())");
  await expect(placer(page)).toHaveCount(0);

  await find(page, "JustRan");
  await row(page, "JustRan").dragTo(canvasNode(page, "B"));
  await placer(page).getByTestId("condition-dependency").selectOption("A");
  await addIt(page);
  const question = page.getByTestId("schedule-question");
  await expect(question).toContainText("B already has a condition");
  // Cancelled: what was chosen is still there.
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await expect(placer(page).getByTestId("condition-dependency")).toHaveValue("A");
  await addIt(page);
  await question.getByTestId("schedule-choice-Any").check();
  await question.getByTestId("schedule-question-go").click();
  await onDisk(file).toContain("(B, pnl.Any(pnl.AtTrialStart(), pnl.JustRan(A)))");
  await expect(placer(page)).toHaveCount(0);
});

test("with the keyboard alone @ci", async ({ page }) => {
  const file = await open(page, MODEL);
  await find(page, "BeforeNode");
  await row(page, "BeforeNode").getByRole("button").first().focus();
  await page.keyboard.press("Enter");
  const ring = page.getByTestId("keyboard-placement");
  await expect(ring).toBeFocused();
  for (let i = 0; i < 4; i++) {
    const said = (await hint(page).textContent())!;
    if (said.includes(", on C.")) break;
    await page.keyboard.press("Tab");
    await expect(hint(page)).not.toHaveText(said); // else the next look is at the last node's words
  }
  await expect(hint(page)).toContainText(", on C.");
  await page.keyboard.press("Enter");
  await expect(placer(page)).toContainText("Before which node should C run?");
  const field = placer(page).locator("select, input").first();
  await expect(field).toBeFocused();
  // One node to choose, or a tick for each.
  if ((await field.evaluate((e) => e.tagName)) === "INPUT" && !(await field.isChecked())) await page.keyboard.press("Space");
  await page.keyboard.press("Enter");
  await onDisk(file).toMatch(/add_condition\(C, pnl\.BeforeNodes?\(A\)\)/);
  // Done: the focus is back in the panel, where it started.
  await expect(placer(page)).toHaveCount(0);
  await expect(row(page, "BeforeNode").locator(":focus")).toHaveCount(1);
});

test("a projection refuses it and offers the node it goes to @ci", async ({ page }) => {
  const file = await open(page, MODEL);
  await pick(page, "EveryNCalls");
  const at = await arrowMiddle(page);
  await page.mouse.click(at.x, at.y);
  await expect(page.getByText("A projection can't have a condition: PsyNeuLink runs it when B runs.")).toBeVisible();
  expect(readFileSync(file, "utf8")).toBe(MODEL);
  await instead(page).click();
  // The arrow's other end is the node it goes by, to start with.
  await expect(placer(page).getByTestId("condition-dependency")).toHaveValue("A");
  await addIt(page);
  await onDisk(file).toContain("(B, pnl.EveryNCalls(A, ");
});

test("dragged over a projection, the pointer's reason is said before it is dropped @ci", async ({ page }) => {
  await open(page, MODEL);
  await find(page, "AtPass");
  const at = await arrowMiddle(page);
  const from = (await row(page, "AtPass").boundingBox())!;
  await page.mouse.move(from.x + 40, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 80, from.y + 20, { steps: 4 });
  const note = page.getByTestId("drop-condition-hint");
  await expect(note).toHaveText("Drop it on the node that waits.");
  await page.mouse.move(at.x, at.y, { steps: 8 });
  await page.mouse.move(at.x, at.y);
  await expect(note).toContainText("A projection can't have a condition");
  await page.mouse.up();
  await expect(note).toHaveCount(0);
  await expect(instead(page)).toHaveText("Put it on B");
});

test("the empty canvas asks for a node, or lets it end the trials @ci", async ({ page }) => {
  const file = await open(page, MODEL);
  await pick(page, "AfterNCalls");
  const at = await empty(page);
  await page.mouse.click(at.x, at.y);
  await expect(page.getByText("A condition goes on a node: the one that waits. Or it can end a trial of comp.")).toBeVisible();
  await instead(page).click();
  await expect(placer(page)).toContainText("When should a trial of comp end?");
  await canvasNode(page, "B").click();
  await placer(page).getByTestId("condition-n").fill("2");
  await addIt(page);
  await onDisk(file).toMatch(/termination_conds.*AfterNCalls\(B, 2\)/s);
});

test("inside a nested composition, and on it @ci", async ({ page }) => {
  const file = await open(page, NESTED);
  await viewSelect(page).selectOption("task");
  await expect(canvasNode(page, "RESPONSE")).toBeVisible();
  await canvasNode(page, "Attention").getByRole("button").first().click(); // open it
  await expect(canvasNode(page, "ATTEND")).toBeVisible();
  await fitGraph(page);
  await pick(page, "EveryNCalls");
  await canvasNode(page, "ATTEND").click();
  // Only its own composition's nodes: RESPONSE is not one to choose.
  await canvasNode(page, "RESPONSE").click();
  await expect(placer(page).getByTestId("condition-dependency")).toHaveValue("settle");
  await addIt(page);
  await onDisk(file).toContain("attention.scheduler.add_condition(attend, pnl.EveryNCalls(settle, ");
  await expect(placer(page)).toHaveCount(0);

  const frame = page.locator(".react-flow__node-compositionNode").first();
  const box = (await frame.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 3);
  await expect(placer(page)).toContainText("Which node should Attention watch?");
  await placer(page).getByTestId("condition-dependency").selectOption("cue");
  await addIt(page);
  await onDisk(file).toContain("task.scheduler.add_condition(attention, pnl.EveryNCalls(cue, ");
  await expect(placer(page)).toHaveCount(0);

  // Model time has no meaning with a composition inside another.
  await page.keyboard.press("Escape");
  await pick(page, "TimeInterval");
  await canvasNode(page, "ATTEND").click();
  await expect(page.getByText(/conditions in model time only in a model with no composition inside another/).first()).toBeVisible();
  await expect(placer(page)).toHaveCount(0);
});
