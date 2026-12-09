/**
 * Renaming a node, in the code and through the Inspector (#632).
 *
 * A user renamed a mechanism in the code editor and got an error that stayed
 * until the server was restarted. Selecting the old name and typing over it
 * passes through `name=''`; PsyNeuLink can't remove an empty-named component
 * from its name registry, so every later build in that worker failed with
 * "RegistryError: Must specify a name or component to remove an entry of dict".
 *
 * Also: a rename carries settings saved under the node's shown name (an
 * arrow's shape, a position saved by name) over to the new name.
 */
import { tip } from "./tip";
import { readOnlyTest as test, expect, closePalette } from "./test-base";
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";

type Page = import("@playwright/test").Page;

const BASE = `import psyneulink as pnl

color = pnl.TransferMechanism(name='COLOR INPUT', input_shapes=[2])
response = pnl.TransferMechanism(name='RESPONSE', input_shapes=[2])

comp = pnl.Composition(name='comp', pathways=[color, response])
`;

function scratch(layout?: object): string {
  const dir = mkdtempSync(path.join(tmpdir(), "rename632-"));
  const file = path.join(dir, "rename632.py");
  writeFileSync(file, BASE);
  if (layout) writeFileSync(path.join(dir, "rename632.pnlview.json"), JSON.stringify(layout));
  return file;
}

async function open(page: Page, file: string) {
  await page.goto("/");
  await closePalette(page);
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await prompt.press("Enter");
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 90_000 });
}

const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);

/** Type the whole text, and wait for the preview it starts. */
async function typeAndPreview(page: Page, text: string) {
  const previewed = page.waitForResponse((r) => r.url().endsWith("/api/model/preview"), { timeout: 60_000 });
  const editor = page.locator(".cm-content");
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
  const r = await previewed;
  return (await r.json()) as { model?: { error?: string } };
}

test.describe("renaming a node (#632)", { tag: "@ci" }, () => {
  test("in the code, through a half-typed empty name: no error, and a save and reopen still work", async ({ page }) => {
    test.setTimeout(180_000);
    const file = scratch();
    await open(page, file);
    // The moment the old name is typed over.
    await typeAndPreview(page, BASE.replace("name='COLOR INPUT'", "name=''"));
    // Before #632, this preview and every build after it failed.
    const typed = await typeAndPreview(page, BASE.replace("name='COLOR INPUT'", "name='HUE'"));
    expect(typed.model?.error ?? "").toBe("");
    await expect(node(page, "HUE")).toBeVisible({ timeout: 60_000 });
    // Saved and opened afresh, the build still works.
    const saved = page.waitForResponse((r) => r.url().endsWith("/api/model/save-source") && r.ok(), { timeout: 60_000 });
    await page.keyboard.press("ControlOrMeta+s");
    await saved;
    expect(readFileSync(file, "utf8")).toMatch(/name='HUE'/);
    await open(page, file);
    await expect(node(page, "HUE")).toBeVisible({ timeout: 60_000 });
  });

  test("in the Inspector: the arrow's shape and a position saved by name follow the new name", async ({ page }) => {
    test.setTimeout(150_000);
    const file = scratch({
      version: 1,
      positions: { "COLOR INPUT": { x: 40, y: 400 }, response: { x: 40, y: 100 } },
      edgeRoutes: { "COLOR INPUT||RESPONSE|": { waypoints: [{ x: 300, y: 250 }] } },
    });
    await open(page, file);
    await node(page, "COLOR INPUT").click();
    await page.locator(tip("Double-click to rename")).first().dblclick();
    const input = page.locator("input:focus");
    const done = page.waitForResponse((r) => r.url().endsWith("/api/model/rename-node") && r.ok(), { timeout: 60_000 });
    await input.fill("HUE");
    await input.press("Enter");
    await done;
    await expect(node(page, "HUE")).toBeVisible({ timeout: 30_000 });
    expect(readFileSync(file, "utf8")).toMatch(/name='HUE'/);
    const layout = JSON.parse(readFileSync(file.replace(/\.py$/, ".pnlview.json"), "utf8"));
    expect(layout.positions).toHaveProperty("HUE");
    expect(layout.positions).not.toHaveProperty("COLOR INPUT");
    expect(Object.keys(layout.edgeRoutes ?? {}).some((k) => k.startsWith("HUE|"))).toBe(true);
    // Still selected, under its new name.
    await expect(page.locator(tip("Double-click to rename")).first()).toHaveText("HUE");
  });
});
