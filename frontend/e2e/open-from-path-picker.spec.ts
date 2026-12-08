/**
 * Open from path… with the system file picker (#641).
 *
 * In the Mac app (a fake pnvFile bridge here) it asks the native panel for a
 * model file and opens the path the panel answers. In a browser the dialog
 * has Browse…, which imports the picked file (a browser never says where a
 * file lives), and the typed path still opens a file where it is.
 */
import { mutatingTest as test, expect } from "./test-base";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";

type Page = import("@playwright/test").Page;

const MODEL = `import psyneulink as pnl

picker_a = pnl.TransferMechanism(name='picker_a')
picker_b = pnl.TransferMechanism(name='picker_b')
picker_model = pnl.Composition(name='picker_model', pathways=[[picker_a, picker_b]])
`;

function scratchModel(name: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), "open-picker-641-"));
  const file = path.join(dir, name);
  writeFileSync(file, MODEL);
  return file;
}

async function openFromPath(page: Page) {
  await page.getByRole("button", { name: /Open/ }).first().click();
  await page.getByRole("button", { name: "Open from path…" }).click();
}

async function expectModelOpen(page: Page) {
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
  await expect(page.locator(".react-flow__node").filter({ hasText: "picker_b" })).toHaveCount(1, { timeout: 60_000 });
}

test.describe("Open from path… uses the system file picker", { tag: "@ci" }, () => {
  test("in the Mac app, the native panel is asked for a model file and its path opens", async ({ page }) => {
    const model = scratchModel("picked_in_panel.py");
    await page.addInitScript((picked) => {
      const w = window as any;
      w.__pnvFileMessages = [];
      w.webkit = {
        messageHandlers: {
          pnvFile: {
            postMessage: async (body: any) => {
              w.__pnvFileMessages.push(body);
              return { path: picked };
            },
          },
        },
      };
    }, model);
    await page.goto("/");
    await openFromPath(page);
    await expectModelOpen(page);
    const sent = await page.evaluate(() => (window as any).__pnvFileMessages);
    expect(sent).toHaveLength(1);
    expect(sent[0].op).toBe("open");
    expect(sent[0].extensions).toEqual(["py", "pnlproject"]);
    expect(sent[0].message).toMatch(/type a path/);
    await expect(page.getByTestId("file-browser-modal")).toHaveCount(0);
  });

  test("in a browser, Browse… imports the picked file", async ({ page }) => {
    // The file input, as in a browser without the File System Access picker.
    await page.addInitScript(() => {
      delete (window as any).showOpenFilePicker;
    });
    const model = scratchModel("picked_in_browser.py");
    await page.goto("/");
    await openFromPath(page);
    const dialog = page.getByTestId("file-browser-modal");
    await expect(dialog.getByTestId("file-browser-browse-note")).toContainText("copied into My Project Folder");
    const chooser = page.waitForEvent("filechooser");
    await dialog.getByTestId("file-browser-browse").click();
    await (await chooser).setFiles(model);
    await expect(dialog).toHaveCount(0);
    await expectModelOpen(page);
  });

  test("in a browser, a typed path still opens the file where it is", async ({ page }) => {
    const model = scratchModel("typed_path.py");
    await page.goto("/");
    await openFromPath(page);
    const typed = page.locator('input[placeholder*="/path/to/model.py"]');
    await typed.fill(model);
    await typed.press("Enter");
    await expectModelOpen(page);
  });
});
