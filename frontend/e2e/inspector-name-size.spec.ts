/**
 * Naming a node and setting its size in the Inspector (#699).
 *
 * Building Stroop by hand, a user put down a TransferMechanism and couldn't
 * rename it or give it a size: the Inspector's name answered only a
 * double-click it gave no sign of, and the size was an unlabelled field on the
 * input port's row. The name is now a field that looks like one, checked as it
 * is typed; renaming a node whose variable is its name renames both, in the
 * code. The size is a labelled Size field with the ports, written as
 * input_shapes=.
 */
import { readOnlyTest as test, expect } from "./test-base";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "fs";
import { homedir, tmpdir } from "os";
import path from "path";
import { fixturePath } from "./fixtures";

type Page = import("@playwright/test").Page;

/** Screenshots for review, when PNV_REVIEW_SHOTS names a folder. */
async function shot(page: Page, name: string) {
  const dir = process.env.PNV_REVIEW_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir.replace(/^~/, homedir()), name) });
}

function scratchModel(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "inspector699-"));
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

const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);
const source = (page: Page) => page.evaluate(() => (window as any).__pnvUndoTest.source() as string);

test.describe("naming a node and setting its size in the Inspector (#699)", { tag: "@ci" }, () => {
  test("a placed TransferMechanism renamed to colors_input and given size 3; Undo takes them back", async ({ page }) => {
    test.setTimeout(150_000);
    const file = scratchModel();
    await open(page, file);

    // Put one down from the Components panel.
    await page.getByPlaceholder("Search components…").fill("TransferMechanism");
    await page.locator('[data-testid="palette-item"][data-type="TransferMechanism"]').first().click();
    const pane = (await page.locator(".react-flow__pane").boundingBox())!;
    const added = page.waitForResponse((r) => r.url().endsWith("/api/model/structural-change") && r.ok());
    await page.mouse.click(pane.x + pane.width * 0.2, pane.y + pane.height * 0.8);
    await added;
    // The notice after placing says where to name and size it.
    await expect(page.getByText(/Name it and set its size in the Inspect tab/).first()).toBeVisible({ timeout: 15_000 });
    await expect(node(page, "New_TransferMechanism_1")).toBeVisible({ timeout: 30_000 });
    // It is kept picked up until Esc (#696), so the click on the canvas below
    // would put down another, and Undo would be for that one (#784).
    await page.keyboard.press("Escape");
    await node(page, "New_TransferMechanism_1").click();
    await page.getByTestId("tab-inspector").click();

    // The name is a field that looks like one; a click edits it.
    const name = page.getByTestId("inspector-name");
    await expect(name).toHaveText("New_TransferMechanism_1");
    await expect(page.getByTestId("inspector-size")).toHaveValue("1");
    await shot(page, "01-placed-node-name-and-size.png");
    await name.click();
    const input = page.getByTestId("inspector-name-input");
    await expect(input).toBeFocused();

    // Checked as it is typed: a space, a keyword, a name the code uses.
    await input.fill("colors input");
    await expect(page.getByTestId("inspector-name-error")).toContainText("letters, digits and _");
    await shot(page, "02-name-checked-as-typed.png");
    await input.press("Enter");
    await expect(input).toBeVisible(); // not written
    await input.fill("sender_mech");
    await expect(page.getByTestId("inspector-name-error")).toContainText("already used");
    await input.fill("colors_input");
    await expect(page.getByTestId("inspector-name-error")).toHaveCount(0);
    const renamed = page.waitForResponse((r) => r.url().endsWith("/api/model/rename-node") && r.ok(), { timeout: 60_000 });
    await input.press("Enter");
    await renamed;

    // Both the variable and name= changed, and the composition's add_node too.
    await expect.poll(() => readFileSync(file, "utf8")).toMatch(/^colors_input = pnl\.TransferMechanism\(/m);
    const afterRename = readFileSync(file, "utf8");
    expect(afterRename).toContain("name='colors_input'");
    expect(afterRename).toMatch(/\.add_node\(colors_input\)/);
    expect(afterRename).not.toContain("New_TransferMechanism_1");
    await expect(node(page, "colors_input")).toBeVisible({ timeout: 30_000 });
    await expect(node(page, "New_TransferMechanism_1")).toHaveCount(0);

    // Size 3, written as input_shapes=[3].
    if (!(await page.getByTestId("inspector-size").isVisible())) await node(page, "colors_input").click();
    const size = page.getByTestId("inspector-size");
    await size.fill("0");
    await expect(page.getByTestId("inspector-size-error")).toBeVisible();
    await size.fill("3");
    const sized = page.waitForResponse((r) => r.url().endsWith("/api/model/structural-change") && r.ok(), { timeout: 60_000 });
    await size.press("Enter");
    await sized;
    await expect.poll(() => readFileSync(file, "utf8")).toMatch(
      /colors_input = pnl\.TransferMechanism\(\s*input_shapes=\[3\],[^)]*?\)?,?\s*name='colors_input'\s*\)/,
    );
    await expect(page.getByTestId("inspector-size")).toHaveValue("3", { timeout: 30_000 });
    await expect(page.getByTestId("inspector-name")).toHaveText("colors_input");
    await shot(page, "03-renamed-and-sized.png");

    // Undo: the size first (back to the [1] the panel writes), then the rename.
    await page.locator(".react-flow__pane").click({ position: { x: 5, y: 5 } });
    expect(await source(page), "the click put nothing down").not.toContain("New_TransferMechanism_1");
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => source(page), { timeout: 15_000 }).toMatch(/^colors_input = pnl\.TransferMechanism\(\s*input_shapes=\[1\]/m);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => source(page), { timeout: 15_000 }).toMatch(/^New_TransferMechanism_1 = pnl\.TransferMechanism\(/m);
    await expect(node(page, "New_TransferMechanism_1")).toBeVisible({ timeout: 30_000 });
    await shot(page, "04-after-two-undos.png");
  });

  test("a size PsyNeuLink can't build is not written, and the reason is shown", async ({ page }) => {
    test.setTimeout(120_000);
    const file = scratchModel();
    // The projection's matrix is 3 by 3, so receiver_mech can only take 3.
    writeFileSync(file, readFileSync(file, "utf8").replace(
      "    receiver=receiver_mech,\n",
      "    receiver=receiver_mech,\n    matrix=[[1, 0, 0], [0, 1, 0], [0, 0, 1]],\n",
    ));
    const before = readFileSync(file, "utf8");
    await open(page, file);
    await node(page, "receiver_mech").click();
    await page.getByTestId("tab-inspector").click();
    const size = page.getByTestId("inspector-size");
    await expect(size).toHaveValue("3");
    await size.fill("2");
    const answered = page.waitForResponse((r) => r.url().endsWith("/api/model/structural-change"), { timeout: 60_000 });
    await size.press("Enter");
    expect((await answered).status()).toBe(400);
    await expect(page.getByTestId("inspector-size-error")).toContainText("couldn't build");
    await expect(size).toHaveValue("3");
    expect(readFileSync(file, "utf8")).toBe(before);
    await shot(page, "05-size-that-does-not-build.png");
  });
});
