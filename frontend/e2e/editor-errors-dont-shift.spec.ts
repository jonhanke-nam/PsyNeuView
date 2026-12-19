/**
 * Errors while you type never move the editor (#636).
 *
 * A user reported that the editor and the things round it jumped about when
 * "sync error" and other errors came and went as they typed. Two things
 * moved: the error banner was a row above the editor, pushing it down and
 * letting it back up; and the "syncing… / synced / sync error" word in the
 * editor's header changed width, or vanished, shifting the controls beside
 * it. Now the banner lies over the editor's foot, the word has a slot as wide
 * as its widest form, and both hold still while keys are coming.
 *
 *   - Typing a line that fails, key by key, then fixing it: the editor, its
 *     header and the header's controls keep their place and size at every
 *     reading, while the error comes and goes.
 *   - With the error showing, typing more (still broken): the sync word stays
 *     on the error through the typing instead of blinking off at each key.
 *     Since #606 B15 it names the cause, "Error on line N", not "sync error".
 *
 * Screenshots land in `$SHOTS_DIR` when it is set.
 */
import { readOnlyTest as test, expect } from "./test-base";
import type { Page } from "@playwright/test";
import path from "path";
import { readFileSync, writeFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import { fixturePath } from "./fixtures";

const BASE = readFileSync(fixturePath("two_mech_projection"), "utf8");

function scratchModel(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "pnv-636-"));
  const file = path.join(dir, "two_mech_projection.py");
  writeFileSync(file, BASE);
  return file;
}

async function shot(page: Page, name: string) {
  const dir = process.env.SHOTS_DIR;
  if (dir) await page.screenshot({ path: path.join(dir, `${name}.png`) });
}

/** The editor, its header, and the header's controls; and the sync word and banner. */
const read = (page: Page) =>
  page.evaluate(() => {
    const pane = document.querySelector('[data-testid="code-editor-pane"]')!;
    const box = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 10) / 10);
    };
    const boxes = {
      editor: box(pane.querySelector(".cm-editor")),
      header: box(pane.firstElementChild?.firstElementChild ?? null),
      fontDown: box(pane.querySelector('[data-testid="editor-text-size-smaller"]')),
      fontUp: box(pane.querySelector('[data-testid="editor-text-size-larger"]')),
      sync: box(pane.querySelector('[data-testid="editor-sync-status"]')),
    };
    const sync = pane.querySelector('[data-testid="editor-sync-status"]')?.getAttribute("data-status") ?? null;
    const banner = pane.querySelector('[data-testid="editor-error-banner"]') !== null;
    return { boxes, sync, banner };
  });

async function openFromPath(page: Page, model: string) {
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await prompt.press("Enter");
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
}

/** Read every 25 ms while `action` runs and for `afterMs` after it. */
async function watch(page: Page, action: () => Promise<void>, afterMs: number) {
  const readings: Awaited<ReturnType<typeof read>>[] = [];
  let done = false;
  const sampler = (async () => {
    while (!done) {
      readings.push(await read(page));
      await page.waitForTimeout(25);
    }
  })();
  await action();
  await page.waitForTimeout(afterMs);
  done = true;
  await sampler;
  return readings;
}

test.describe("errors while you type never move the editor (#636)", { tag: "@ci" }, () => {
  test("the editor and its header hold still while an error comes and goes, and the sync word does not blink", async ({ page }) => {
    test.setTimeout(180_000);
    await page.addInitScript(() => localStorage.setItem("psyneuview_layout_code_visible", "true"));
    await page.setViewportSize({ width: 1440, height: 900 });
    await openFromPath(page, scratchModel());
    const sync = page.getByTestId("editor-sync-status");
    const banner = page.getByTestId("editor-error-banner");
    const start = await read(page);
    expect(start.boxes.editor).not.toBeNull();
    expect(start.banner).toBe(false);
    await shot(page, "636-1-before");

    // A line that parses but fails when it runs, typed key by key.
    const line = page.locator(".cm-line", { hasText: "sender_mech = pnl.TransferMechanism" }).first();
    const breaking = await watch(
      page,
      async () => {
        await line.click({ position: { x: 1, y: 4 } });
        await page.keyboard.press("Home");
        await page.keyboard.type("gain = not_defined_yet\n", { delay: 40 });
        await expect(banner).toBeVisible({ timeout: 60_000 });
        await expect(sync).toHaveAttribute("data-status", "codeError");
        await expect(sync).toContainText(/Error on line \d+|Code error/);
      },
      500,
    );
    await expect(banner).toContainText("not_defined_yet");
    await shot(page, "636-2-error-showing");

    // More typing on a still-broken file: the sync word holds the error.
    const typing = await watch(
      page,
      async () => {
        await page.keyboard.type("# still typing here", { delay: 60 });
      },
      0,
    );
    expect(typing.length, "read during the typing").toBeGreaterThan(5);
    for (const r of typing) {
      expect(r.sync, "the sync word holds still while keys come").toBe("codeError");
      expect(r.banner, "the error banner holds still while keys come").toBe(true);
    }

    // Fixed: the error goes.
    const fixing = await watch(
      page,
      async () => {
        await page.locator(".cm-content").click();
        await page.keyboard.press("ControlOrMeta+a");
        await page.keyboard.insertText(`${BASE}# fixed\n`);
        await expect(banner).toHaveCount(0, { timeout: 60_000 });
        await expect(sync).toHaveAttribute("data-status", "synced", { timeout: 60_000 });
      },
      500,
    );
    await shot(page, "636-3-fixed");

    const all = [...breaking, ...typing, ...fixing];
    expect(all.some((r) => r.banner), "the error banner showed").toBe(true);
    expect(all.some((r) => r.sync === "codeError"), "the sync word said there is a code error").toBe(true);
    for (const r of all) {
      expect(r.boxes, `nothing moved (sync: ${r.sync}, banner: ${r.banner})`).toEqual(start.boxes);
    }
  });
});
