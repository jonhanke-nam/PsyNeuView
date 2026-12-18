/**
 * Placing components quickly writes each one once, under its own name (#698).
 *
 * Seen live: after putting down several TransferMechanisms from the Components
 * panel, the code had two identical `New_TransferMechanism_1 = …` blocks and the
 * summary counted more mechanisms than were placed. Each placement picked its
 * name from the names the page knew, and the page learns of a new node only
 * when the write before it comes back, so two placements made in quick
 * succession picked the same name.
 */
import { readOnlyTest as test, expect } from "./test-base";
import { readFileSync, writeFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fixturePath } from "./fixtures";

type Page = import("@playwright/test").Page;

function scratchModel(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "place698-"));
  const file = path.join(dir, "two_mech_projection.py");
  writeFileSync(file, readFileSync(fixturePath("two_mech_projection"), "utf8"));
  return file;
}

async function open(page: Page, file: string) {
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await prompt.press("Enter");
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("palette-sidebar")).toBeVisible();
}

async function item(page: Page, type: string) {
  await page.getByPlaceholder("Search components…").fill(type);
  const el = page.locator(`[data-testid="palette-item"][data-type="${type}"]`).first();
  await expect(el).toBeVisible();
  return el;
}

/** Count the add_node writes that have come back. */
function addsAnswered(page: Page) {
  const answered = { n: 0 };
  page.on("response", (r) => {
    if (r.url().endsWith("/api/model/structural-change") && r.request().postDataJSON()?.changes?.action === "add_node") answered.n += 1;
  });
  return answered;
}

/** The TransferMechanism declarations the code holds, by name. */
function declared(file: string): string[] {
  return [...readFileSync(file, "utf8").matchAll(/^(\w+)\s*=\s*pnl\.TransferMechanism\(/gm)].map((m) => m[1]);
}

/** The Inspector's Components section: how many mechanisms, from "Mechanisms (7)". */
async function mechanismCount(page: Page): Promise<number> {
  const header = page.getByTestId("fold-components.mechanisms").last();
  if (!(await header.count())) return -1;
  return Number(((await header.textContent()) ?? "").replace(/\D+/g, ""));
}

test.describe("placing components quickly writes each once (#698)", { tag: "@ci" }, () => {
  test("three put down at once, by Option-click and click: three declarations, three names", async ({ page }) => {
    const file = scratchModel();
    const answered = addsAnswered(page);
    await open(page, file);
    const before = declared(file);
    await expect.poll(() => mechanismCount(page)).toBeGreaterThan(0);
    const countBefore = await mechanismCount(page);

    const tm = await item(page, "TransferMechanism");
    await tm.click();
    const pane = (await page.locator(".react-flow__pane").boundingBox())!;
    // No waiting between them: the second and third are made while the first
    // is still being written. The clicks are on empty graph, clear of the two
    // nodes down the middle: while placing, a click on a mechanism selects it
    // instead (#696).
    await page.keyboard.down("Alt");
    await page.mouse.click(pane.x + pane.width * 0.08, pane.y + pane.height * 0.4);
    await page.mouse.click(pane.x + pane.width * 0.92, pane.y + pane.height * 0.4);
    await page.keyboard.up("Alt");
    await page.mouse.click(pane.x + pane.width * 0.92, pane.y + pane.height * 0.6);
    await expect.poll(() => answered.n, { timeout: 60_000 }).toBe(3);

    const added = declared(file).filter((n) => !before.includes(n));
    expect(added).toHaveLength(3);
    expect(new Set(added).size).toBe(3);
    // Each is added to the composition once.
    for (const name of added) {
      expect(readFileSync(file, "utf8").match(new RegExp(`\\.add_node\\(${name}\\)`, "g"))).toHaveLength(1);
    }
    await expect(page.locator('.react-flow__node[data-id^="New_TransferMechanism"]')).toHaveCount(3, { timeout: 30_000 });
    await expect.poll(() => mechanismCount(page)).toBe(countBefore + 3);
  });

  test("a drop and a click made together: two declarations, two names", async ({ page }) => {
    const file = scratchModel();
    const answered = addsAnswered(page);
    await open(page, file);
    const before = declared(file);
    const tm = await item(page, "TransferMechanism");
    const pane = (await page.locator(".react-flow__pane").boundingBox())!;
    await tm.dragTo(page.locator(".react-flow__pane"), { targetPosition: { x: pane.width * 0.2, y: pane.height * 0.8 } });
    await tm.click();
    // On empty graph: a click on a mechanism while placing selects it (#696).
    await page.mouse.click(pane.x + pane.width * 0.92, pane.y + pane.height * 0.45);
    await expect.poll(() => answered.n, { timeout: 60_000 }).toBe(2);
    const added = declared(file).filter((n) => !before.includes(n));
    expect(added).toHaveLength(2);
    expect(new Set(added).size).toBe(2);
  });
});
