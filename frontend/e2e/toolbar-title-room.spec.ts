/**
 * The model's name wins the toolbar's space (#522).
 *
 * With every badge showing (the file's format, "PsyNeuLink from GitHub ·
 * read only") and the Mac app's "Updated to …" notice, a 1440 px window
 * shows a reference model's whole title: the badges fold to small dots, with
 * their words on hover and their pop-ups still a click away, and the update
 * notice sits in the bar under the toolbar, not in it. The toolbar keeps its
 * height. The Mac app's bridge and the PsyNeuLink-source answer are stubbed,
 * as in app-update-notice.spec.ts.
 *
 * The second test is not a test: with PNV_TOOLBAR_REVIEW_DIR set it saves the
 * toolbar at four window widths for the owner to look at.
 */
import { mkdirSync } from "fs";
import type { Page } from "@playwright/test";
import { mutatingTest as test, expect } from "./test-base";

const MODELS = [
  { file: "Botvinick_conflict_monitoring_model.py", title: "Conflict Monitoring — Stroop (Botvinick et al. 2001)" },
  { file: "Cohen_Huston1994.py", title: "Stroop — Bidirectional (Cohen & Huston 1994)" },
  { file: "MontagueDayanSejnowski96.py", title: "TD Learning / dopamine (Montague, Dayan & Sejnowski 1996)" },
];

/** Everything the owner's toolbar showed: a just-updated Mac app and a managed PsyNeuLink. */
async function crowdTheToolbar(page: Page) {
  await page.addInitScript(() => {
    const w = window as any;
    const state: any = {
      install: { running: "PsyNeuView 0.6.18-rc1", choice: "bundled", checkoutPath: null, includedVersion: "0.6.18-rc1", recentCheckouts: [] },
      app: { name: "PsyNeuView", version: "0.6.18-rc1", build: "0.6.18-rc1", builtAt: null },
      autoRestart: false, launchAtLogin: false, developerMode: false,
      reportSendWith: "ask", reportSendTo: "", reportSendToDefault: "contact@example.org",
      autoInstallUpdates: false, autoInstallOffer: false, lastUpdateCheck: null,
      justUpdated: { version: "0.6.18-rc1", releaseNotesURL: null },
      appUpdate: { available: false },
    };
    w.webkit = { messageHandlers: { pnvSettings: { postMessage: async (body: any) => {
      if (body.op === "dismissJustUpdated") state.justUpdated = null;
      return JSON.parse(JSON.stringify(state));
    } } } };
  });
  await page.route("**/api/model/pnl-source", (route) =>
    route.fulfill({
      json: { owned: true, kind: "github", editable: false, message: "This file is part of the PsyNeuLink that PsyNeuView installed from GitHub." },
    }),
  );
}

async function openReference(page: Page, title: string) {
  if (!(await page.getByTestId("open-menu-list").isVisible())) await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-list").locator(`[data-catalog-label="${title}"]`).click();
  await expect(page.getByTestId("model-title-label")).toHaveText(new RegExp(`^${title.slice(0, 6).replace(/[/]/g, "\\/")}`), { timeout: 90_000 });
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 90_000 });
}

test.describe("the model's name wins the toolbar's space (#522)", { tag: "@ci" }, () => {
  test("the Stroop and TD Learning titles show in full at 1440 px, beside every badge and the update notice", async ({ page }) => {
    test.setTimeout(240_000);
    await crowdTheToolbar(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const toolbar = page.getByTestId("app-toolbar");
    await expect(toolbar).toBeVisible();
    const emptyHeight = (await toolbar.boundingBox())!.height;

    for (const m of MODELS) {
      await openReference(page, m.title);
      const label = page.getByTestId("model-title-label");
      await expect(label).toHaveText(m.title);
      await expect(page.getByTestId("model-title-file")).toHaveText(m.file);
      // Shown, not clipped by the button around it.
      const clipped = await label.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const outer = (el.closest('[data-testid="model-title"]') as HTMLElement).getBoundingClientRect();
        return box.right > outer.right + 0.5 || el.scrollWidth > el.clientWidth + 0.5;
      });
      expect(clipped).toBe(false);
      // The badges are still there, folded to dots if need be, saying what they are.
      const source = page.getByTestId("pnl-source-badge");
      await expect(source).toBeVisible();
      await expect(source).toHaveAccessibleName(/PsyNeuLink from GitHub · read only/);
      // The update notice is under the toolbar, not in it.
      const notice = page.getByTestId("app-update-notice");
      await expect(notice).toContainText("Updated to 0.6.18-rc1");
      expect(await toolbar.locator('[data-testid="app-update-notice"]').count()).toBe(0);
      // The toolbar's height does not change.
      expect((await toolbar.boundingBox())!.height).toBe(emptyHeight);
    }

    // A folded badge still opens its note.
    await page.getByTestId("pnl-source-badge").click();
    await expect(page.getByTestId("pnl-read-only-note")).toBeVisible();
  });
});

test.describe("toolbar title review shots (#522)", () => {
  test("toolbar at four widths, for review", async ({ page }) => {
    const dir = process.env.PNV_TOOLBAR_REVIEW_DIR;
    test.skip(!dir, "review shots only: set PNV_TOOLBAR_REVIEW_DIR");
    test.setTimeout(600_000);
    const out = (dir as string).replace(/^~/, process.env.HOME ?? "~");
    const prefix = process.env.PNV_TOOLBAR_REVIEW_PREFIX ?? "shot";
    // Common widths; PNV_TOOLBAR_REVIEW_WIDTHS=1024,1280 for others.
    const WIDTHS = (process.env.PNV_TOOLBAR_REVIEW_WIDTHS ?? "1280,1440,1728,2000").split(",").map(Number);
    mkdirSync(out, { recursive: true });
    await crowdTheToolbar(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    // Toasts sit over the toolbar's right end; hide them for the picture.
    await page.addStyleTag({ content: '[data-testid="notification"] { display: none !important; }' });
    let n = 0;
    for (const m of MODELS) {
      await openReference(page, m.title);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        await page.mouse.move(width / 2, 600);
        await page.waitForFunction(() => document.fonts.ready.then(() => true));
        await page.screenshot({
          path: `${out}/${prefix}-${String(++n).padStart(2, "0")}-${m.file.replace(".py", "")}-${width}.png`,
          clip: { x: 0, y: 0, width, height: 140 },
        });
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    }
  });
});
