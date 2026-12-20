/**
 * #856: the show_graph tab is a developer's setting, Settings ▸ Developer ▸
 * Show PsyNeuLink's show_graph tab, off by default.
 *
 * Off, there is no show_graph tab. On, it is the last tab, named
 * "show_graph" in the developer purple with no badge or tag beside it, says
 * what it is on hover and is read as "show_graph, developer tab"; it opens
 * and draws as before. Off again while it is chosen, the panel goes back to
 * the Inspector. A new install starts with it off; an existing user keeps it
 * on and is told once that it is now a developer setting, with a button to
 * the setting (owner's decision, 2026-12-19). (It replaces #864's "(to be
 * removed)" tab.)
 */
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { readOnlyTest as test, expect, SHOW_GRAPH_NOTICE_KEY, SHOW_GRAPH_TAB_KEY } from "./test-base";
import { fixturePath } from "./fixtures";
import { tip } from "./tip";

type Page = import("@playwright/test").Page;

const NOTE =
  "Developer tab: PsyNeuLink's own drawing of the model, for checking PsyNeuView's graph against it. Purple marks developer things. Turn it off in Settings ▸ Developer.";

async function openModel(page: Page) {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "showgraph-856-"));
  const model = path.join(dir, "two_mech_projection.py");
  writeFileSync(model, readFileSync(fixturePath("two_mech_projection"), "utf8"));
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
}

/** The developer purple, as the page draws it. */
function developerPurple(page: Page): Promise<string> {
  return page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--pnv-developer)";
    document.body.appendChild(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    return c;
  });
}

async function setSetting(page: Page, on: boolean) {
  await page.getByTestId("settings-button").click();
  await page.getByTestId("settings-section-developer").click();
  const box = page.getByTestId("setting-show-graph-tab");
  await expect(box).toBeVisible();
  // A developer's setting: the badge on its group.
  await expect(page.getByTestId("settings-group-show-graph-tab").getByTestId("developer-badge")).toHaveAttribute(
    "data-audience",
    "developers",
  );
  if (on) await box.check();
  else await box.uncheck();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-panel")).toHaveCount(0);
}

test("the show_graph tab is off by default, and on it is a purple developer's tab that still draws", { tag: "@ci" }, async ({ page }) => {
  // A regular user's state: the harness turns the tab on for the suite.
  await page.addInitScript((key) => localStorage.removeItem(key), SHOW_GRAPH_TAB_KEY);
  await openModel(page);

  const bar = page.locator('[data-pnv-where="Bottom tabs"]');
  const tab = page.getByTestId("tab-show_graph");
  await expect(bar.getByTestId("tab-inspector")).toBeVisible();
  await expect(tab).toHaveCount(0);

  await setSetting(page, true);
  await expect(tab).toBeVisible();

  // Last of the tabs.
  const ids = await bar.locator('button[data-testid^="tab-"]').evaluateAll((els) =>
    els.map((el) => el.getAttribute("data-testid")),
  );
  expect(ids[ids.length - 1]).toBe("tab-show_graph");
  // #863: Style is the Graph Style ▾ menu now, not a tab.
  expect(ids).not.toContain("tab-style");
  // #868: Run, Learn and Run State are the one Execution tab now.
  for (const old of ["tab-run", "tab-learn", "tab-run-state"]) expect(ids).not.toContain(old);

  // Named show_graph, nothing beside it; purple, at the other tabs' size.
  await expect(tab).toHaveText("show_graph");
  await expect(tab.getByTestId("developer-badge")).toHaveCount(0);
  await expect(page.getByTestId("tab-show_graph-tag")).toHaveCount(0);
  await expect(tab).toHaveAttribute("data-developer", "true");
  await expect(tab).toHaveAccessibleName("show_graph, developer tab");
  await expect(bar.locator(tip(NOTE, { exact: true }))).toHaveCount(1);
  const purple = await developerPurple(page);
  const look = (id: string) =>
    page.getByTestId(id).evaluate((el) => {
      const s = getComputedStyle(el);
      return { color: s.color, fontSize: s.fontSize };
    });
  expect((await look("tab-show_graph")).color).toBe(purple);
  expect((await look("tab-show_graph")).fontSize).toBe((await look("tab-inspector")).fontSize);

  // Chosen, it opens, says what it is for, and draws (still purple).
  const picture = page.waitForResponse(
    (r) => r.url().includes("/api/model/show-graph") && !(r.request().postData() || "").includes('"format":"dot"'),
    { timeout: 60_000 },
  );
  await tab.click();
  await expect(page.getByTestId("show-graph-tab-note")).toHaveText(NOTE);
  expect((await look("tab-show_graph")).color).toBe(purple);
  const response = await picture;
  if (!response.ok()) {
    const detail = String((await response.json().catch(() => ({})))?.detail ?? "");
    test.skip(/graphviz|executable|dot/i.test(detail), `no Graphviz programs here: ${detail.slice(0, 120)}`);
  }
  expect(response.ok()).toBe(true);
  await expect(page.locator("svg g.node").first()).toBeVisible({ timeout: 30_000 });

  // Off again while it is chosen: the tab goes, and the panel shows the Inspector.
  await setSetting(page, false);
  await expect(tab).toHaveCount(0);
  await expect(page.getByTestId("panel-inspector")).toBeVisible();
});

test("an existing user keeps the tab, and is told once it is now a developer setting", { tag: "@ci" }, async ({ page }) => {
  // An existing user's first start of this version: PsyNeuView's settings are
  // there (the harness's), the tab's setting and its notice not yet.
  await page.addInitScript(
    ([tabKey, noticeKey]) => {
      // Only the first load: a reload must not start it over.
      if (sessionStorage.getItem("pnv-856-seeded")) return;
      sessionStorage.setItem("pnv-856-seeded", "1");
      localStorage.removeItem(tabKey);
      localStorage.removeItem(noticeKey);
    },
    [SHOW_GRAPH_TAB_KEY, SHOW_GRAPH_NOTICE_KEY] as const,
  );
  await page.goto("/");
  // Kept on: the tab is there.
  await expect(page.getByTestId("tab-show_graph")).toBeVisible({ timeout: 30_000 });
  const notice = page.getByTestId("show-graph-tab-notice");
  await expect(notice).toBeVisible({ timeout: 15_000 });
  await expect(notice.getByTestId("dialog-header")).toContainText("The show_graph tab is now a developer setting");
  await expect(notice).toContainText("kept on for you");
  await expect(page.getByTestId("show-graph-tab-notice-setting")).toHaveText(
    "Settings ▸ Developer ▸ Show PsyNeuLink's show_graph tab",
  );

  // #930: the Developer section's install details arrive late and load above
  // the setting. Made slow here (they once arrived just after the scroll on
  // CI, and pushed the setting below the fold), in a short window.
  await page.setViewportSize({ width: 1280, height: 640 });
  let slowed = 0;
  const slow = async (route: import("@playwright/test").Route) => {
    slowed++;
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  };
  await page.route("**/api/settings/info", slow);
  await page.route("**/api/locations", slow);
  const details = page.waitForResponse((r) => r.url().includes("/api/locations"), { timeout: 30_000 });

  await page.getByTestId("show-graph-tab-notice-open").click();
  await expect(notice).toHaveCount(0);
  await expect(page.getByTestId("settings-content-developer")).toBeVisible();
  // Flashed, as a search result is.
  await expect(page.locator(".pnv-setting-flash [data-testid='setting-show-graph-tab']")).toHaveCount(1);
  await details;
  expect(slowed, "the install details were slowed").toBeGreaterThan(0);
  // Once the details are in and the section has settled, it is still in view.
  await page.waitForTimeout(800);
  await expect(page.getByTestId("setting-show-graph-tab")).toBeInViewport();
  await expect(page.getByTestId("setting-show-graph-tab")).toBeFocused();
  await page.unroute("**/api/settings/info");
  await page.unroute("**/api/locations");
  await expect(page.getByTestId("setting-show-graph-tab")).toBeChecked();
  expect(await page.evaluate((k) => localStorage.getItem(k), SHOW_GRAPH_NOTICE_KEY)).toBe("seen");

  // Turned off, it stays off, and the notice stays answered, after a reload.
  await page.getByTestId("setting-show-graph-tab").uncheck();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("tab-show_graph")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("app-toolbar")).toBeVisible();
  await expect(page.getByTestId("tab-inspector")).toBeVisible();
  await expect(page.getByTestId("tab-show_graph")).toHaveCount(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), SHOW_GRAPH_NOTICE_KEY)).toBe("seen");
});

test("a new install starts with the tab off and no notice", { tag: "@ci" }, async ({ page }) => {
  // Nothing of PsyNeuView's saved yet: after the harness's seeding, clear it
  // all, on the first load only.
  await page.addInitScript(() => {
    if (sessionStorage.getItem("pnv-856-new")) return;
    sessionStorage.setItem("pnv-856-new", "1");
    localStorage.clear();
  });
  await page.goto("/");
  await expect(page.getByTestId("app-toolbar")).toBeVisible();
  expect(await page.evaluate((k) => localStorage.getItem(k), SHOW_GRAPH_NOTICE_KEY)).toBe("none");
  expect(await page.evaluate((k) => localStorage.getItem(k), SHOW_GRAPH_TAB_KEY)).toBe(null);
  await expect(page.getByTestId("tab-show_graph")).toHaveCount(0);
  await expect(page.getByTestId("show-graph-tab-notice")).toHaveCount(0);
});
