/**
 * Revert to Original, and Undo of the conversion of `import *`, with code that
 * isn't saved (#795).
 *
 * Both put another whole text in the editor and the file. Code typed just
 * before, or that couldn't be built, was in neither afterwards, nor in
 * History, and nothing was asked. Now each asks first, and one Undo brings
 * back what was typed, also what was typed while the reply was out (the
 * replies are held, so this doesn't depend on the machine's speed).
 */
import type { Page } from "@playwright/test";
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { mutatingTest as test, expect } from "./test-base";
import { openModel } from "./showGraphViews";

const STAR = `from psyneulink import *

a = TransferMechanism(name='a')
comp = Composition(name='comp')
comp.add_node(a)
`;
const ORIGINAL = `import psyneulink as pnl
# as it was before it was converted
a = pnl.TransferMechanism(name='a')
comp = pnl.Composition(name='comp')
comp.add_node(a)
`;
const STANDARD = `# PsyNeuLink Model File
import psyneulink as pnl

a = pnl.TransferMechanism(name='a')
comp = pnl.Composition(name='comp')
comp.add_node(a)
`;

const KINDS = [
  { name: "Revert to Original", becomes: ORIGINAL, route: "**/api/model/save-source",
    button: (p: Page) => p.getByTestId("diagnostics-details").getByRole("button", { name: "Revert to Original" }) },
  { name: "Undo of the import conversion", becomes: STAR, route: "**/api/model/undo-star-convert",
    button: (p: Page) => p.getByTestId("undo-star-conversion") },
];
type Kind = (typeof KINDS)[number];

const TYPED = "\n# typed, not saved\nz = pnl.TransferMechanism(name='z')\ncomp.add_node(z)\n";
const BROKEN = "\nthis is not python\n";

const editor = (page: Page) => page.locator(".cm-content");
const code = (page: Page) =>
  editor(page).evaluate((el) => {
    type EditorView = { state: { doc: { toString(): string } } };
    return (el as unknown as { cmTile: { root: { view: EditorView } } }).cmTile.root.view.state.doc.toString();
  });
const typeCode = async (page: Page, text: string) => {
  await editor(page).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
};
const dialog = (page: Page) => page.getByTestId("replace-code-dialog");
const unsaved = (page: Page) => page.getByTestId("unsaved-dot");

async function open(page: Page, kind: Kind) {
  const dir = mkdtempSync(path.join(tmpdir(), "replace795-"));
  const file = path.join(dir, "model.py");
  if (kind.becomes === STAR) writeFileSync(file, STAR);
  else {
    writeFileSync(file, STANDARD);
    writeFileSync(path.join(dir, "model.original.py"), ORIGINAL);
  }
  await page.goto("/");
  await openModel(page, file);
  await page.getByTestId("diagnostics-toggle").click();
  await expect(kind.button(page)).toBeVisible();
  return { file, opened: await code(page) };
}

for (const kind of KINDS) test.describe(`${kind.name} (#795)`, () => {
  test.describe.configure({ timeout: 120_000 });

  for (const [what, text] of [["code typed just before", TYPED], ["code that can't be built", BROKEN]]) {
    test(`${what}: asks first, and one Undo brings it back @ci`, async ({ page }) => {
      const { file, opened } = await open(page, kind);
      const typed = opened + text;
      await typeCode(page, typed);
      if (text === BROKEN) await expect(page.getByText("Showing the last version that built.")).toBeVisible({ timeout: 60_000 });
      await kind.button(page).click();
      await expect(dialog(page)).toContainText("You have changes that aren't saved.");
      // Cancel and Escape change nothing.
      await page.getByTestId("replace-code-cancel").click();
      await expect(dialog(page)).toHaveCount(0);
      expect(await code(page)).toBe(typed);
      expect(readFileSync(file, "utf8")).toBe(opened);

      await kind.button(page).click();
      await page.getByTestId("replace-code-confirm").click();
      await expect.poll(() => code(page), { timeout: 60_000 }).toBe(kind.becomes);
      expect(readFileSync(file, "utf8")).toBe(kind.becomes);
      await expect(unsaved(page)).toHaveCount(0);

      await page.getByTestId("undo-button").click();
      await expect.poll(() => code(page)).toBe(typed);
      await expect(unsaved(page)).toBeVisible();
      // Undo never writes the file.
      expect(readFileSync(file, "utf8")).toBe(kind.becomes);
    });
  }

  test("nothing unsaved: no question, and one Undo takes it back @ci", async ({ page }) => {
    const { file, opened } = await open(page, kind);
    await kind.button(page).click();
    await expect.poll(() => code(page), { timeout: 60_000 }).toBe(kind.becomes);
    expect(readFileSync(file, "utf8")).toBe(kind.becomes);
    await page.getByTestId("undo-button").click();
    await expect.poll(() => code(page)).toBe(opened);
  });

  test("typed while the reply is out, with Undo pressed before it comes @ci", async ({ page }) => {
    const { file, opened } = await open(page, kind);
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route(kind.route, async (r) => {
      const answer = await r.fetch();
      await held;
      await r.fulfill({ response: answer });
    });
    await kind.button(page).click();
    await expect.poll(() => readFileSync(file, "utf8"), { timeout: 30_000 }).toBe(kind.becomes);
    const typed = opened + TYPED;
    await typeCode(page, typed);
    // With the keys: the button is grey until the first step is in History, after the reply.
    await page.keyboard.press("ControlOrMeta+z");
    // Long enough for an Undo that doesn't wait to have changed the code.
    await page.waitForTimeout(500);
    expect(await code(page), "Undo waits for the reply").toBe(typed);
    const undone = page.waitForResponse((r) => r.url().endsWith("/api/model/preview"));
    release();
    await undone;
    await expect(page.getByText("Undo brings back the code you had.")).toBeVisible();
    await expect.poll(() => code(page), { message: "only the replacement is taken back" }).toBe(typed);
    await expect(unsaved(page)).toBeVisible();
  });

  test("a file changed elsewhere is not written over, and the typed code stays @ci", async ({ page }) => {
    const { file, opened } = await open(page, kind);
    const typed = opened + TYPED;
    await typeCode(page, typed);
    await kind.button(page).click();
    const elsewhere = `${opened}# changed in another editor\n`;
    writeFileSync(file, elsewhere);
    await page.getByTestId("replace-code-confirm").click();
    await expect(page.getByText("The file changed on disk since it was opened here. Nothing was replaced.")).toBeVisible();
    expect(readFileSync(file, "utf8")).toBe(elsewhere);
    expect(await code(page)).toBe(typed);
  });
});

test("another model opened while the backup is read is left alone (#795) @ci", async ({ page }) => {
  test.setTimeout(120_000);
  const kind = KINDS.find((k) => k.name.includes("Revert"))!;
  const { file } = await open(page, kind);
  const other = path.join(mkdtempSync(path.join(tmpdir(), "replace795-")), "other.py");
  writeFileSync(other, `${STANDARD}# another model\n`);

  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  let reading = false;
  await page.route("**/api/model/load", async (r) => {
    if (r.request().postDataJSON().file_path.endsWith(".original.py")) {
      reading = true;
      await held;
    }
    await r.continue();
  });
  await kind.button(page).click();
  await expect.poll(() => reading).toBe(true);
  await openModel(page, other);
  await expect.poll(() => code(page)).toContain("# another model");
  release();
  // The model it was asked for gets its original back; the open one keeps its code.
  await expect.poll(() => readFileSync(file, "utf8"), { timeout: 60_000 }).toBe(kind.becomes);
  expect(readFileSync(other, "utf8")).toContain("# another model");
  expect(await code(page)).toContain("# another model");
});
