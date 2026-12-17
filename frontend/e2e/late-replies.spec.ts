/**
 * A reply that comes late doesn't undo what you chose since (#795).
 *
 * The page asks whether the model is locked after every save, and for the
 * diary as it starts, while their controls work. An answer sent before a
 * click and arriving after it put the old value back: a locked model looked
 * editable, and a diary just started looked stopped, so nothing more was
 * recorded in it. The answers are fetched first and held here, so the order is
 * always the one that failed. The other orders are in
 * src/stores/accessStaleReply.test.ts.
 */
import type { Page } from "@playwright/test";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { mutatingTest as test, expect } from "./test-base";
import { openModel } from "./showGraphViews";

const MODEL = "import psyneulink as pnl\n\na = pnl.TransferMechanism(name='a')\ncomp = pnl.Composition(name='comp')\ncomp.add_node(a)\n";

function scratch() {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "late795-")), "late.py");
  writeFileSync(file, MODEL);
  return file;
}

/** Hold the page's reads of `url`: answered by the server now, given to the page at `release`. */
async function holdReads(page: Page, url: RegExp) {
  let open = () => {};
  const gate = new Promise<void>((r) => (open = r));
  let given = 0;
  await page.route(url, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const answer = await route.fetch();
    given++;
    await gate;
    await route.fulfill({ response: answer });
  });
  return {
    waiting: () => given,
    release: async () => {
      const last = page.waitForResponse((r) => url.test(r.url()) && r.request().method() === "GET");
      open();
      await last;
      // The page has the answer; let it draw what it makes of it.
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 100))));
    },
  };
}

async function typeAndSave(page: Page, text: string) {
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/api/model/save-source")),
    page.keyboard.press("ControlOrMeta+s"),
  ]);
  await expect(page.getByTestId("unsaved-dot")).toHaveCount(0, { timeout: 30_000 });
}

test("a model locked just after a save stays shown as locked @ci", async ({ page }) => {
  await page.goto("/");
  await openModel(page, scratch());
  const editor = page.locator(".cm-content");
  await expect(editor).not.toHaveAttribute("aria-readonly", "true");
  const reads = await holdReads(page, /\/api\/model\/edit-mode\?/);
  await typeAndSave(page, `${MODEL}# saved\n`);
  await expect.poll(reads.waiting).toBeGreaterThan(0);

  await page.getByTestId("open-menu").click();
  await page.getByTestId("layout-menu-lock-model").click();
  await expect(editor).toHaveAttribute("aria-readonly", "true");
  await reads.release();
  await expect(editor, "still locked once the older answer is in").toHaveAttribute("aria-readonly", "true");
});

test("a diary session started before the page heard about the diary goes on recording @ci", async ({ page }) => {
  try {
    const reads = await holdReads(page, /\/api\/diary$/);
    await page.goto("/");
    await openModel(page, scratch());
    await expect.poll(reads.waiting).toBeGreaterThan(0);
    await page.getByTestId("open-menu").click();
    await page.getByTestId("file-menu-diary-start").click();
    await page.getByTestId("start-diary-name").fill("Late answers");
    await page.getByTestId("start-diary-start").click();
    await expect(page.getByTestId("diary-pill")).toBeVisible();
    await reads.release();
    await expect(page.getByTestId("diary-pill"), "still recording once the older answer is in").toBeVisible();
    const recorded = page.waitForResponse((r) => r.url().endsWith("/api/diary/entries") && (r.request().postData() ?? "").includes('"save"'));
    await typeAndSave(page, `${MODEL}# in the diary\n`);
    expect((await (await recorded).json()).recorded).toBe(true);
  } finally {
    await page.request.post("/api/diary/stop").catch(() => {});
  }
});
