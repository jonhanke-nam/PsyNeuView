/**
 * Opening or importing a model never takes code that isn't saved without
 * asking (#822).
 *
 * The question used to come only when the open was asked for, and the model on
 * screen can be typed in until the new one arrives. Each test holds that
 * answer, types, and lets it go. Importing MDF didn't ask at all, and a .py
 * was written over another file of its name.
 */
import type { Dialog, Page, Route } from "@playwright/test";
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { mutatingTest as test, expect } from "./test-base";
import { fixturePath } from "./fixtures";
import { openModel, settledBoxes } from "./showGraphViews";

const TYPED = "# typed while it opens";
const editor = (page: Page) => page.locator(".cm-content").first();
const shown = (page: Page, name: string) => page.getByTestId("model-name").locator(`[data-tip*="${name}"]`);

function copies(...names: string[]): string[] {
  const dir = mkdtempSync(path.join(tmpdir(), "open822-"));
  return names.map((name) => {
    const file = path.join(dir, name);
    writeFileSync(file, readFileSync(fixturePath("two_mech_projection"), "utf8"));
    return file;
  });
}

async function type(page: Page, text: string) {
  await editor(page).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText(`\n${text}\n`);
  await expect(editor(page)).toContainText(text);
}

/** Keep the reply to the next `route` request until it is let go. */
async function hold(page: Page, url: string, about: string) {
  let held = false;
  let arrived = () => {};
  let go = () => {};
  const out = new Promise<void>((r) => (arrived = r));
  const released = new Promise<void>((r) => (go = r));
  await page.route(url, async (route: Route) => {
    if (held || !(route.request().postData() ?? "").includes(about)) return route.fallback();
    held = true;
    const response = await route.fetch();
    arrived();
    await released;
    await route.fulfill({ response });
  });
  return { out, go };
}

/** Answer the page's questions, and keep what they said. */
function answers(page: Page, yes: boolean): string[] {
  const asked: string[] = [];
  page.on("dialog", (d: Dialog) => {
    asked.push(d.message());
    void (yes ? d.accept() : d.dismiss());
  });
  return asked;
}

async function askFor(page: Page, file: string) {
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await prompt.press("Enter");
}

async function importFile(page: Page, item: "model" | "mdf", file: { name: string; text: string }) {
  await page.getByTestId("open-menu").click();
  await page.getByTestId("file-menu-import").click();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId(`file-menu-import-${item}`).click()]);
  await chooser.setFiles({ name: file.name, mimeType: "text/plain", buffer: Buffer.from(file.text) });
}

test.describe("opening a model keeps code that isn't saved (#822)", { tag: "@ci" }, () => {
  for (const yes of [false, true]) {
    test(`typed while another model opens: asked, and ${yes ? "opened" : "kept"}`, async ({ page }) => {
      const [first, second] = copies("first_822.py", "second_822.py");
      const asked = answers(page, yes);
      await page.goto("/");
      await openModel(page, first);
      const opening = await hold(page, "**/api/model/load", "second_822.py");
      await askFor(page, second);
      await opening.out;
      expect(asked).toEqual([]);
      await type(page, TYPED);
      opening.go();
      await expect.poll(() => asked).toEqual([
        "You changed first_822.py while second_822.py was opening, and those changes aren't saved. They will be lost. Open second_822.py anyway?",
      ]);
      if (yes) {
        await expect(shown(page, "second_822.py")).toBeVisible();
        await expect(editor(page)).not.toContainText(TYPED);
      } else {
        await expect(page.getByTestId("notification-message").filter({ hasText: "second_822.py wasn't opened" })).toBeVisible();
        await expect(shown(page, "first_822.py")).toBeVisible();
        await expect(editor(page)).toContainText(TYPED);
      }
    });
  }

  test("typed and saved while another model opens: nothing to ask, and it is in the file", async ({ page }) => {
    const [first, second] = copies("first_822.py", "second_822.py");
    const asked = answers(page, false);
    await page.goto("/");
    await openModel(page, first);
    const opening = await hold(page, "**/api/model/load", "second_822.py");
    const saving = await hold(page, "**/api/model/save-source", "first_822.py");
    await askFor(page, second);
    await opening.out;
    await type(page, TYPED);
    await page.getByTestId("toolbar-save").click();
    await saving.out;
    // The model arrives while the save is still out.
    const arrived = page.waitForResponse((r) => r.url().endsWith("/api/model/load"));
    opening.go();
    await arrived;
    saving.go();
    await expect(shown(page, "second_822.py")).toBeVisible();
    expect(asked).toEqual([]);
    expect(readFileSync(first, "utf8")).toContain(TYPED);
  });

  test("the open file opened again, and saved meanwhile: the newer code stays", async ({ page }) => {
    const [first] = copies("first_822.py");
    const asked = answers(page, false);
    await page.goto("/");
    await openModel(page, first);
    const opening = await hold(page, "**/api/model/load", "first_822.py");
    await askFor(page, first);
    await opening.out;
    await type(page, TYPED);
    await page.getByTestId("toolbar-save").click();
    await expect.poll(() => readFileSync(first, "utf8")).toContain(TYPED);
    await expect(page.getByTestId("unsaved-dot")).toHaveCount(0);
    // Drawn again from the file as it is now, not as it was when it was asked for.
    let loads = 0;
    page.on("response", (r) => void (r.url().endsWith("/api/model/load") && loads++));
    opening.go();
    await expect.poll(() => loads).toBe(2);
    await settledBoxes(page);
    await expect(editor(page)).toContainText(TYPED);
    expect(asked).toEqual([]);
  });

  test("importing a .py: asked about what was typed meanwhile, and before another file of its name is replaced", async ({ page }) => {
    const [first] = copies("first_822.py");
    const name = `import_822_${Date.now()}.py`;
    const source = readFileSync(first, "utf8");
    const asked = answers(page, false);
    await page.goto("/");
    await openModel(page, first);
    const opening = await hold(page, "**/api/model/load", name);
    await importFile(page, "model", { name, text: source });
    await opening.out;
    await type(page, TYPED);
    opening.go();
    await expect.poll(() => asked.length).toBe(1);
    expect(asked[0]).toContain(`You changed first_822.py while ${name} was opening`);
    await expect(editor(page)).toContainText(TYPED);

    await page.getByTestId("toolbar-save").click();
    await expect(page.getByTestId("unsaved-dot")).toHaveCount(0);
    // The file is in the models folder now. The same code again replaces nothing.
    await importFile(page, "model", { name, text: source });
    await expect(shown(page, name)).toBeVisible({ timeout: 30_000 });
    expect(asked).toHaveLength(1);
    // Other code does.
    const dirs = await (await page.request.get("/api/models/dirs")).json();
    await importFile(page, "model", { name, text: `${source}\n# another model\n` });
    await expect.poll(() => asked.length, { timeout: 30_000 }).toBe(2);
    expect(asked[1]).toBe(`${name} is already in your models folder, and its code is different. Replace it with the file you are importing?`);
    expect(readFileSync(path.join(dirs.default_save_dir, name), "utf8")).toBe(source);
  });

  test("importing MDF asks about unsaved code", async ({ page }) => {
    const [first] = copies("first_822.py");
    const asked = answers(page, false);
    const sent: string[] = [];
    page.on("request", (r) => r.url().includes("/import-mdf") && sent.push(r.url()));
    await page.goto("/");
    await openModel(page, first);
    await type(page, TYPED);
    await importFile(page, "mdf", { name: "model.json", text: "{}" });
    await expect.poll(() => asked).toEqual(["You have unsaved changes that will be lost. Import anyway?"]);
    expect(sent).toEqual([]);
    await expect(editor(page)).toContainText(TYPED);
  });
});
