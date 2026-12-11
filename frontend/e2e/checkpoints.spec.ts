/**
 * Checkpoints: automatic versions of each model (#722).
 *
 * PsyNeuView keeps versions of a model for the user, outside the project
 * folder: every N minutes while editing (if the code changed), just before
 * anything replaces the file, and by name (File ▸ Save a version…). File ▸
 * Versions… lists them with a diff, Restore (one ⌘Z takes it back) and Open
 * as a copy. Off until the user says yes to the one-time question on their
 * first edit. Opening a model whose newest version holds unsaved edits offers
 * them back. With autosave on, the toolbar's Save button hides (Automatic).
 *
 * The harness answers the one-time question for the run (playwright.config),
 * so the consent tests reset it, and every test here puts the settings back.
 *
 * Screenshots land in `$SHOTS_DIR` when it is set (the review sheet).
 */
import type { Page } from "@playwright/test";
import { readOnlyTest as test, expect } from "./test-base";
import { existsSync, readdirSync, readFileSync, utimesSync, writeFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fixturePath } from "./fixtures";

const BASE = readFileSync(fixturePath("two_mech_projection"), "utf8");
const EDITED = `${BASE}\n# edited in PsyNeuView\n`;
const MORE = `${BASE}\n# edited in PsyNeuView\n# and again\n`;
const LOST = `${BASE}\n# typed before the window closed\n`;

function scratchModel(name = "two_mech_projection.py") {
  const dir = mkdtempSync(path.join(tmpdir(), "versions722-"));
  const file = path.join(dir, name);
  writeFileSync(file, BASE);
  return file;
}

async function shot(page: Page, name: string, clip?: { x: number; y: number; width: number; height: number }) {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  await page.waitForTimeout(150); // let a tooltip or a fade settle
  await page.screenshot({ path: path.join(dir, `${name}.png`), ...(clip ? { clip } : {}) });
}

async function setCheckpoints(page: Page, s: Record<string, unknown>) {
  const r = await page.request.post("/api/settings/checkpoints", { data: s });
  expect(r.ok()).toBe(true);
}

async function setAutosave(page: Page, setting: { enabled?: boolean; seconds?: number }) {
  const r = await page.request.post("/api/settings/autosave", { data: setting });
  expect(r.ok()).toBe(true);
}

async function list(page: Page, file: string) {
  const r = await page.request.get(`/api/checkpoints?file_path=${encodeURIComponent(file)}`);
  expect(r.ok()).toBe(true);
  return (await r.json()).checkpoints as { id: string; reason: string; name: string | null }[];
}

async function openModel(page: Page, model: string) {
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await prompt.press("Enter");
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
}

async function typeIntoEditor(page: Page, text: string) {
  const editor = page.locator(".cm-content");
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
}

const editorText = (page: Page) => page.locator(".cm-content");

async function openFileMenu(page: Page) {
  await page.getByTestId("open-menu").click();
  await expect(page.getByTestId("open-menu-list")).toBeVisible();
}

async function openVersions(page: Page) {
  await openFileMenu(page);
  await page.getByTestId("file-menu-versions").click();
  await expect(page.getByTestId("versions-panel")).toBeVisible();
}

async function openModelFilesSettings(page: Page) {
  await page.getByTestId("settings-button").click();
  await expect(page.getByTestId("settings-panel")).toBeVisible();
  await page.getByTestId("settings-section-general").click();
  await expect(page.getByTestId("settings-group-model-files")).toBeVisible();
}

test.describe("checkpoints: automatic versions (#722)", { tag: "@ci" }, () => {
  test.afterEach(async ({ page }) => {
    await setCheckpoints(page, { enabled: false, asked: true, minutes: 5 });
    await setAutosave(page, { enabled: false, seconds: 10 });
    await page.evaluate(() => {
      try {
        localStorage.removeItem("psyneuview.toolbar.saveButton");
      } catch {
        // storage blocked: nothing to put back
      }
    });
  });

  test("the first edit asks once; Yes turns them on, and a version is kept before Save", async ({ page }) => {
    test.setTimeout(180_000);
    await setCheckpoints(page, { enabled: false, asked: false });
    const model = scratchModel();
    await openModel(page, model);
    await expect(page.getByTestId("versions-consent")).toHaveCount(0);

    await typeIntoEditor(page, EDITED);
    const consent = page.getByTestId("versions-consent");
    await expect(consent).toBeVisible();
    await expect(consent).toContainText("Keep automatic versions of your models so nothing is lost?");
    await expect(consent).toContainText("never in your project folder");
    // It never took the keyboard: typing carries on in the editor.
    await page.keyboard.insertText("\n# still typing");
    await expect(editorText(page)).toContainText("# still typing");
    await shot(page, "01-consent-prompt");
    // The 24 px target floor.
    for (const id of ["versions-consent-yes", "versions-consent-no"]) {
      const box = await page.getByTestId(id).boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(24);
    }

    await page.getByTestId("versions-consent-yes").click();
    await expect(consent).toHaveCount(0);
    const s = await (await page.request.get("/api/settings/checkpoints")).json();
    expect(s.enabled).toBe(true);
    expect(s.asked).toBe(true);

    // Save: the file's previous content is kept as "Before save".
    await page.getByTestId("toolbar-save").click();
    await expect.poll(() => readFileSync(model, "utf8")).toContain("# still typing");
    await expect.poll(async () => (await list(page, model)).map((c) => c.reason)).toContain("save");
    await openVersions(page);
    await expect(page.getByTestId("versions-row").first()).toHaveAttribute("data-reason", "save");
    await expect(page.getByTestId("versions-row-reason").first()).toHaveText("Before save");
    // Checkpoints are never written into the project folder.
    expect(readFileSync(model, "utf8")).toContain("# still typing");
    expect(existsSync(path.join(path.dirname(model), "checkpoints"))).toBe(false);
  });

  test("Not now leaves them off and doesn't ask again", async ({ page }) => {
    test.setTimeout(120_000);
    await setCheckpoints(page, { enabled: false, asked: false });
    const model = scratchModel();
    await openModel(page, model);
    await typeIntoEditor(page, EDITED);
    await page.getByTestId("versions-consent-no").click();
    await expect(page.getByTestId("versions-consent")).toHaveCount(0);
    const s = await (await page.request.get("/api/settings/checkpoints")).json();
    expect(s).toMatchObject({ enabled: false, asked: true });

    // Not asked again, on this model or after a reload.
    await typeIntoEditor(page, MORE);
    await page.waitForTimeout(500);
    await expect(page.getByTestId("versions-consent")).toHaveCount(0);
    await page.getByTestId("toolbar-save").click();
    await expect.poll(() => readFileSync(model, "utf8")).toBe(MORE);
    expect(await list(page, model)).toEqual([]);
  });

  test("while editing, a version is kept after the interval if the code changed", async ({ page }) => {
    test.setTimeout(120_000);
    await setCheckpoints(page, { enabled: true, asked: true });
    // A short interval for the test, instead of the setting's minutes.
    await page.addInitScript(() => {
      (window as unknown as { __pnvCheckpointIntervalMs: number }).__pnvCheckpointIntervalMs = 1500;
    });
    const model = scratchModel();
    await openModel(page, model);
    expect(await list(page, model)).toEqual([]);
    await typeIntoEditor(page, EDITED);
    await expect.poll(async () => (await list(page, model)).map((c) => c.reason), { timeout: 15_000 }).toEqual(["editing"]);
    // The file itself is untouched: the version isn't a save.
    expect(readFileSync(model, "utf8")).toBe(BASE);
    // Nothing more while nothing changes.
    await page.waitForTimeout(2500);
    expect(await list(page, model)).toHaveLength(1);
  });

  test("Versions shows a diff; Restore puts a version in the editor, and one ⌘Z takes it back", async ({ page }) => {
    test.setTimeout(180_000);
    await setCheckpoints(page, { enabled: true, asked: true });
    const model = scratchModel();
    await openModel(page, model);
    await typeIntoEditor(page, EDITED);
    await page.getByTestId("toolbar-save").click();
    await expect.poll(() => readFileSync(model, "utf8")).toBe(EDITED);
    await expect.poll(async () => (await list(page, model)).length).toBe(1);

    await openFileMenu(page);
    await expect(page.getByTestId("file-menu-versions")).toBeVisible();
    await expect(page.getByTestId("file-menu-save-version")).toBeVisible();
    await page.getByTestId("file-menu-versions").hover();
    await shot(page, "02-file-menu-versions");
    await page.getByTestId("file-menu-versions").click();
    const panel = page.getByTestId("versions-panel");
    await expect(panel).toBeVisible();
    await expect(page.getByTestId("versions-summary")).toContainText("2 lines added");
    await expect(page.getByTestId("versions-diff")).toContainText("# edited in PsyNeuView");
    await shot(page, "03-versions-panel-diff");
    const rowBox = await page.getByTestId("versions-row").first().boundingBox();
    expect(rowBox!.height).toBeGreaterThanOrEqual(24);

    await page.getByTestId("versions-restore").click();
    await expect(panel).toHaveCount(0);
    await expect(editorText(page)).not.toContainText("# edited in PsyNeuView");
    // Not written: the file changes only on Save.
    expect(readFileSync(model, "utf8")).toBe(EDITED);
    await expect(page.getByTestId("unsaved-dot")).toBeVisible();
    // The editor's code was kept as a version before it was replaced.
    await expect.poll(async () => (await list(page, model)).map((c) => c.reason)).toContain("restore");

    await page.locator(".react-flow__pane").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("ControlOrMeta+z");
    await expect(editorText(page)).toContainText("# edited in PsyNeuView");
  });

  test("Open as a copy writes a new file beside the model and opens it", async ({ page }) => {
    test.setTimeout(180_000);
    await setCheckpoints(page, { enabled: true, asked: true });
    const model = scratchModel();
    await openModel(page, model);
    await typeIntoEditor(page, EDITED);
    await page.getByTestId("toolbar-save").click();
    await expect.poll(async () => (await list(page, model)).length).toBe(1);
    await openVersions(page);
    await page.getByTestId("versions-open-copy").click();
    await expect(page.getByTestId("versions-panel")).toHaveCount(0);
    await expect(page.getByTestId("model-title")).toContainText("two_mech_projection_version_", { timeout: 60_000 });
    // The copy holds the version's code; the model's own file is untouched.
    const dir = path.dirname(model);
    const names = readdirSync(dir);
    const copy = names.find((n) => n.startsWith("two_mech_projection_version_") && n.endsWith(".py"));
    expect(copy).toBeTruthy();
    expect(readFileSync(path.join(dir, copy!), "utf8")).toBe(BASE);
    expect(readFileSync(model, "utf8")).toBe(EDITED);
  });

  test("Save a version… keeps the editor's code by name, even with automatic versions off", async ({ page }) => {
    test.setTimeout(120_000);
    const model = scratchModel();
    await openModel(page, model);
    await typeIntoEditor(page, EDITED);
    await openFileMenu(page);
    await page.getByTestId("file-menu-save-version").click();
    const dialog = page.getByTestId("save-version-dialog");
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId("save-version-save")).toBeDisabled();
    await page.getByTestId("save-version-name").fill("before adding learning");
    await shot(page, "04-save-a-version");
    await page.getByTestId("save-version-name").press("Enter");
    await expect(dialog).toHaveCount(0);
    const kept = await list(page, model);
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ reason: "named", name: "before adding learning" });
    // The file wasn't saved.
    expect(readFileSync(model, "utf8")).toBe(BASE);

    // Rename it from Versions.
    await openVersions(page);
    await expect(page.getByTestId("versions-row-name").first()).toHaveText("before adding learning");
    await page.getByTestId("versions-rename").click();
    await page.getByTestId("versions-rename-input").fill("first try");
    await page.getByTestId("versions-rename-save").click();
    await expect(page.getByTestId("versions-row-name").first()).toHaveText("first try");
    // And delete it.
    await page.getByTestId("versions-delete").click();
    await page.getByTestId("versions-delete-confirm").click();
    await expect(page.getByTestId("versions-empty")).toBeVisible();
  });

  test("crash recovery: unsaved edits newer than the file are offered back on open", async ({ page }) => {
    test.setTimeout(180_000);
    await setCheckpoints(page, { enabled: true, asked: true });
    const model = scratchModel();
    // The file was last written ten minutes ago; the edits were kept since.
    const old = new Date(Date.now() - 10 * 60_000);
    utimesSync(model, old, old);
    const r = await page.request.post("/api/checkpoints", { data: { file_path: model, source: LOST, reason: "editing" } });
    expect(r.ok()).toBe(true);

    await openModel(page, model);
    const card = page.getByTestId("versions-recovery");
    await expect(card).toBeVisible();
    await expect(page.getByTestId("versions-recovery-message")).toContainText(/Recover unsaved changes from \d{1,2}:\d{2} [AP]M\?/);
    await shot(page, "05-recovery-prompt");

    // Show differences opens Versions on them.
    await page.getByTestId("versions-recovery-diff").click();
    await expect(page.getByTestId("versions-panel")).toBeVisible();
    await expect(page.getByTestId("versions-diff")).toContainText("# typed before the window closed");
    await page.getByTestId("versions-close").click();

    await page.getByTestId("versions-recovery-recover").click();
    await expect(card).toHaveCount(0);
    await expect(editorText(page)).toContainText("# typed before the window closed");
    await expect(page.getByTestId("unsaved-dot")).toBeVisible();
    expect(readFileSync(model, "utf8")).toBe(BASE);

    // Not offered again.
    await openModel(page, model);
    await page.waitForTimeout(1000);
    await expect(card).toHaveCount(0);
  });

  test("settings rows show only while versions are on; Delete all removes this model's", async ({ page }) => {
    test.setTimeout(120_000);
    const model = scratchModel();
    await openModel(page, model);
    await openModelFilesSettings(page);
    const on = page.getByTestId("setting-checkpoints");
    await expect(on).not.toBeChecked();
    for (const id of ["minutes", "keep-hours", "hourly-days", "daily-days", "max-mb"]) {
      await expect(page.getByTestId(`setting-checkpoints-${id}`)).toHaveCount(0);
    }
    await on.check();
    await expect(page.getByTestId("setting-checkpoints-minutes")).toHaveValue("5");
    await expect(page.getByTestId("setting-checkpoints-keep-hours")).toHaveValue("1");
    await expect(page.getByTestId("setting-checkpoints-hourly-days")).toHaveValue("1");
    await expect(page.getByTestId("setting-checkpoints-daily-days")).toHaveValue("30");
    await expect(page.getByTestId("setting-checkpoints-max-mb")).toHaveValue("100");
    await page.getByTestId("setting-checkpoints-minutes").fill("12");
    await page.getByTestId("setting-checkpoints-minutes").press("Enter");
    await expect.poll(async () => (await (await page.request.get("/api/settings/checkpoints")).json()).minutes).toBe(12);
    await page.getByTestId("settings-versions").scrollIntoViewIfNeeded();
    await shot(page, "06-settings-versions-rows");

    // Delete all, confirmed.
    for (const source of ["a = 1\n", "a = 2\n"]) {
      await page.request.post("/api/checkpoints", { data: { file_path: model, source, reason: "editing" } });
    }
    expect(await list(page, model)).toHaveLength(2);
    await page.getByTestId("versions-delete-all").click();
    await expect(page.getByTestId("versions-delete-all-confirm")).toContainText("can't be undone");
    await page.getByTestId("versions-delete-all-yes").click();
    await expect.poll(async () => (await list(page, model)).length).toBe(0);

    await on.uncheck();
    await expect(page.getByTestId("setting-checkpoints-minutes")).toHaveCount(0);
  });

  test("Show Save button: Automatic hides it while autosave is on, and nothing in the toolbar moves", async ({ page }) => {
    test.setTimeout(120_000);
    const model = scratchModel();
    await openModel(page, model);
    const save = page.getByTestId("toolbar-save");
    await expect(save).toBeVisible();
    const after = () =>
      save.evaluate((el) => {
        const next = el.nextElementSibling as HTMLElement | null;
        const r = el.getBoundingClientRect();
        return { x: r.x, width: r.width, nextX: next ? next.getBoundingClientRect().x : null };
      });
    const before = await after();

    // Autosave on, in Settings (a long delay, so this test's edit isn't saved).
    await setAutosave(page, { seconds: 600 });
    await openModelFilesSettings(page);
    await page.getByTestId("setting-autosave").check();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-panel")).toHaveCount(0);
    await expect(save).toBeHidden();
    await expect(save).toHaveAttribute("data-save-button", "hidden");
    expect(await after()).toEqual(before);
    // File ▸ Save and the unsaved dot are still there.
    await typeIntoEditor(page, EDITED);
    await expect(page.getByTestId("unsaved-dot")).toBeVisible();
    await openFileMenu(page);
    await expect(page.getByTestId("file-menu-save")).toBeVisible();
    await page.keyboard.press("Escape");
    await shot(page, "07-save-button-hidden-autosave-on", { x: 0, y: 0, width: 1280, height: 110 });

    // Always shows it; Never takes it out.
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-section-appearance").click();
    const setting = page.getByTestId("setting-save-button");
    await expect(setting).toHaveValue("auto");
    await setting.selectOption("always");
    await page.keyboard.press("Escape");
    await expect(save).toBeVisible();
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-section-appearance").click();
    await page.getByTestId("setting-save-button").selectOption("never");
    await page.keyboard.press("Escape");
    await expect(save).toHaveCount(0);
  });
});
