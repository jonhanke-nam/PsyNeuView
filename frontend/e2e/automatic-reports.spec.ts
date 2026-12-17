/**
 * Automatic problem reports, step A (#796): the question, the switch and "See
 * what would be sent". Nothing can be sent yet, so all of it is in developer mode
 * only and says so, and no request leaves for anywhere but PsyNeuView.
 *
 * PNV_SHOTS=<folder> also saves the pictures for review.
 */
import type { Page } from "@playwright/test";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";

import { expect, readOnlyTest as test } from "./test-base";

const URL = "/api/settings/automatic-reports";
const SECRET = "Zebrafinch";

async function shot(page: Page, name: string) {
  if (process.env.PNV_SHOTS) await page.screenshot({ path: path.join(process.env.PNV_SHOTS, `${name}.png`) });
}

async function open(page: Page, developer: boolean) {
  await page.addInitScript((on) => {
    localStorage.setItem("psyneuview_ui_prefs_developerMode", String(on));
  }, developer);
  await page.goto("/");
  await expect(page.getByTestId("settings-button")).toBeVisible();
}

async function openDeveloper(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("psyneuview:open-settings", { detail: { section: "developer" } })));
  await expect(page.getByTestId("settings-panel")).toBeVisible();
}

test.describe.configure({ mode: "serial" });

test.describe("automatic problem reports (#796)", { tag: "@ci" }, () => {
  let elsewhere: string[];

  test.beforeEach(async ({ page, baseURL }) => {
    elsewhere = [];
    const own = new globalThis.URL(baseURL!).host;
    page.on("request", (r) => {
      const u = new globalThis.URL(r.url());
      if (/^(http|ws)s?:$/.test(u.protocol) && u.host !== own) elsewhere.push(r.url());
    });
    // Off, with the question not answered, whatever an earlier test left.
    await page.request.post(URL, { data: { on: false } });
    await page.request.post(URL, { data: { asked: false } });
  });

  test.afterEach(async ({ page }) => {
    expect(elsewhere).toEqual([]);
    await page.request.post(URL, { data: { on: false } });
  });

  test("outside developer mode there is no question and no switch", async ({ page }) => {
    await open(page, false);
    await openDeveloper(page);
    await expect(page.getByTestId("setting-developer-mode")).toBeVisible();
    await expect(page.getByTestId("setting-automatic-reports")).toHaveCount(0);
    await expect(page.getByTestId("automatic-reports-question")).toHaveCount(0);
  });

  test("the question is honest, No is remembered, and × asks again next time", async ({ page }) => {
    await open(page, true);
    const card = page.getByTestId("automatic-reports-question");
    await expect(card).toContainText("nothing can be sent yet");
    await shot(page, "01-the-question");
    await page.getByTestId("automatic-reports-question-list").click();
    await expect(page.getByTestId("automatic-reports-never")).toContainText("Your models");
    await shot(page, "02-the-question-with-the-list");

    await page.getByTestId("automatic-reports-question-dismiss").click();
    await expect(card).toHaveCount(0);
    await page.reload();
    await expect(card).toBeVisible();

    await page.getByTestId("automatic-reports-question-no").click();
    await expect(card).toHaveCount(0);
    const s = await (await page.request.get(URL)).json();
    expect([s.on, s.asked, s.id]).toEqual([false, true, null]);
  });

  test("Yes shows the report: useful, with nothing of the model's in it", async ({ page }) => {
    test.setTimeout(120_000);
    const dir = mkdtempSync(path.join(tmpdir(), "pnv-reports-"));
    const good = path.join(dir, `${SECRET}.py`);
    writeFileSync(good, `import psyneulink as pnl\n\na = pnl.ProcessingMechanism(name='${SECRET}')\ncomp = pnl.Composition(name='${SECRET} c', pathways=[a])\n`);
    const bad = path.join(dir, `${SECRET}_bad.py`);
    writeFileSync(bad, `import psyneulink as pnl\n\na = pnl.TransferMechanism(name='${SECRET}', noise='${SECRET}')\n`);
    await open(page, true);
    for (let i = 0; i < 3; i++) {
      expect((await page.request.post("/api/model/load", { data: { file_path: good } })).ok()).toBe(true);
    }
    await page.request.post("/api/model/load", { data: { file_path: bad } });

    await page.getByTestId("automatic-reports-question-yes").click();
    const look = page.getByTestId("automatic-reports-look");
    await expect(page.getByTestId("automatic-reports-nothing-sent")).toContainText("Nothing has been sent.");
    await expect(page.getByTestId("automatic-reports-group-memory")).toContainText("Models opened");
    const error = page.getByTestId("automatic-reports-error").first();
    await expect(error).toContainText("PsyNeuLink");
    await shot(page, "03-see-what-would-be-sent");
    await page.getByTestId("automatic-reports-group-times").scrollIntoViewIfNeeded();
    await shot(page, "04-memory-over-a-session");
    await error.scrollIntoViewIfNeeded();
    await shot(page, "05-errors");
    await page.getByTestId("automatic-reports-exact-toggle").click();
    const exact = JSON.parse(await page.getByTestId("automatic-reports-exact").innerText());
    expect(exact.memory.points.at(-1).models_opened).toBeGreaterThan(0);
    expect(exact.report.install_id).toMatch(/^[0-9a-f]{32}$/);
    expect((await look.innerText()).toLowerCase()).not.toContain(SECRET.toLowerCase());
    expect(JSON.stringify(exact).toLowerCase()).not.toContain(SECRET.toLowerCase());
    await page.getByTestId("automatic-reports-exact").scrollIntoViewIfNeeded();
    await shot(page, "06-the-exact-data");
    await page.keyboard.press("Escape");
    await expect(look).toHaveCount(0);
  });

  test("the switch is off by default, makes an ID, replaces it, and forgets it", async ({ page }) => {
    await page.request.post(URL, { data: { asked: true } });
    await open(page, true);
    await openDeveloper(page);
    const sw = page.getByTestId("setting-automatic-reports");
    // The groups above it grow when they have loaded.
    await expect(page.getByTestId("settings-group-install-locations")).not.toContainText("Loading…");
    const top = () => page.getByTestId("settings-group-automatic-reports").evaluate((e) => e.scrollIntoView({ block: "start" }));
    await top();
    await expect(sw).not.toBeChecked();
    await expect(page.getByTestId("automatic-reports-id")).toHaveCount(0);
    await shot(page, "07-settings-off");
    await sw.check();
    const id = page.getByTestId("automatic-reports-id");
    await expect(id).toHaveText(/^[0-9a-f]{32}$/);
    await top();
    await shot(page, "08-settings-on");
    const first = await id.innerText();
    await page.getByTestId("automatic-reports-new-id").click();
    await expect(id).not.toHaveText(first);

    // It opens over Settings, and Escape closes only it.
    await page.getByTestId("automatic-reports-see").click();
    await expect(page.getByTestId("automatic-reports-look")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("automatic-reports-look")).toHaveCount(0);
    await expect(page.getByTestId("settings-panel")).toBeVisible();

    await sw.uncheck();
    await expect(id).toHaveCount(0);
    await page.getByTestId("automatic-reports-see").click();
    await expect(page.getByTestId("automatic-reports-nothing-sent")).toContainText("Automatic reports are off");
  });
});
