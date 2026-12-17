/**
 * Components panel fixes from the panel's review (#608): the clear-cut ones.
 *
 * - #622: a base row's "base" tag is never cut off at the panel's 260 px
 *   width (at a 1440 px window), the row keeps its height, and the row's
 *   tooltip has the name in full.
 * - #623: the strip's open menu draws over the strip's edge tab.
 * - #625: Recently Used records a component only after it was added: an add
 *   the server refuses isn't listed; one that works is.
 * - #626: one accurate tooltip per kind of component (mechanism or
 *   composition, function, projection, port).
 * - #627: the strip menu's ✕ and the favourite star (◧ went, #608 decision 2)
 *   have spoken names and hit areas of at least 24 × 24 px; so does the
 *   search box (a name).
 * - #629: the strip-shortcuts setting's help counts the Ports menu.
 */
import { readOnlyTest as test, expect } from "./test-base";
import { readFileSync, writeFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fixturePath } from "./fixtures";

type Page = import("@playwright/test").Page;
type Locator = import("@playwright/test").Locator;

/** Every group that holds a base row, unfolded. */
const BASE_GROUPS = [
  "mechanisms", "mechanisms.processing", "mechanisms.processing.transfer",
  "mechanisms.processing.transfer.recurrent", "mechanisms.processing.integrator",
  "mechanisms.processing.objective", "mechanisms.processing.objective.comparator",
  "mechanisms.modulatory", "mechanisms.modulatory.control",
  "compositions", "compositions.autodiff", "compositions.cfa",
];
/** #608 decision 4: PsyNeuLink's groups have nine base rows. */
const BASE_ROWS = 9;

async function open(page: Page, opts: { start?: "strip" | "open"; extra?: Record<string, string> } = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(({ start, extra }) => {
    localStorage.setItem("psyneuview.components.start", start);
    for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
  }, { start: opts.start ?? "open", extra: opts.extra ?? {} });
  const dir = mkdtempSync(path.join(tmpdir(), "panel-fixes-"));
  const file = path.join(dir, "two_mech_projection.py");
  writeFileSync(file, readFileSync(fixturePath("two_mech_projection"), "utf8"));
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await prompt.press("Enter");
  await page.getByRole("button", { name: /^Skip$/ }).click({ timeout: 5000 }).catch(() => {});
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("palette-sidebar")).toBeVisible();
}

function row(page: Page, type: string): Locator {
  return page.locator(`[data-testid="palette-item"][data-type="${type}"]`).first();
}

async function search(page: Page, type: string): Promise<Locator> {
  await page.getByPlaceholder("Search components…").fill(type);
  const el = row(page, type);
  await expect(el).toBeVisible();
  return el;
}

/**
 * The area over which a click lands on `el`: the extent of the points around
 * its centre where the element (or something inside it) is hit.
 */
async function hitArea(el: Locator): Promise<{ width: number; height: number }> {
  return el.evaluate((node) => {
    const r = node.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const hits = (x: number, y: number) => {
      const h = document.elementFromPoint(x, y);
      return !!h && (h === node || node.contains(h));
    };
    let left = 0, right = 0, up = 0, down = 0;
    while (left < 40 && hits(cx - left - 1, cy)) left++;
    while (right < 40 && hits(cx + right + 1, cy)) right++;
    while (up < 40 && hits(cx, cy - up - 1)) up++;
    while (down < 40 && hits(cx, cy + down + 1)) down++;
    return { width: left + right + 1, height: up + down + 1 };
  });
}

test.describe("Components panel fixes (#622, #623, #625, #626, #627, #629)", { tag: "@ci" }, () => {
  test("#622: at 1440 px no base tag is cut off, and the rows keep their height", async ({ page }) => {
    await open(page, { extra: { psyneuview_palette_expanded: JSON.stringify(BASE_GROUPS) } });
    const tags = page.getByTestId("palette-base-tag");
    await expect(tags).toHaveCount(BASE_ROWS);
    const plainHeight = (await row(page, "KWTAMechanism").boundingBox())!.height;
    for (let i = 0; i < BASE_ROWS; i++) {
      const tag = tags.nth(i);
      const baseRow = tag.locator('xpath=ancestor::*[@data-testid="palette-item"][1]');
      const type = await baseRow.getAttribute("data-type");
      // The whole tag is drawn: nothing inside it is clipped, it reads "base",
      // and it ends before the row's star (so the star doesn't cover it).
      await expect(tag).toHaveText("base");
      expect(await tag.evaluate((e) => e.scrollWidth <= e.clientWidth), `${type}'s tag fits`).toBe(true);
      const t = (await tag.boundingBox())!;
      const star = (await baseRow.getByTestId("palette-fav-star").boundingBox())!;
      const panel = (await page.getByTestId("palette-sidebar").boundingBox())!;
      expect(t.x + t.width, `${type}'s tag ends before its star`).toBeLessThanOrEqual(star.x);
      expect(t.x + t.width, `${type}'s tag is inside the panel`).toBeLessThanOrEqual(panel.x + panel.width);
      // The row is as tall as a row without a tag.
      expect(Math.abs((await baseRow.boundingBox())!.height - plainHeight), `${type}'s row height`).toBeLessThan(0.5);
      // The tooltip has the name in full.
      await expect(baseRow).toHaveAttribute("data-tip", new RegExp(`^${type} \\(base\\) — `));
    }
    // A long label is cut short on the row, and given in full on hover.
    const long = await search(page, "HypersphericalToCartesian");
    await expect(long).toHaveAttribute("data-tip", /^HypersphericalToCartesian — /);
  });

  test("#623: the strip's open menu is drawn over the strip's edge tab", async ({ page }) => {
    await open(page, { start: "strip" });
    const tab = page.getByTestId("palette-strip-expand");
    await expect(tab).toBeVisible();
    await page.locator('[data-testid="palette-category"][data-category="mechanisms"]').click();
    const menu = page.getByTestId("palette-compact-flyout");
    await expect(menu).toBeVisible();
    const tb = (await tab.boundingBox())!;
    const mb = (await menu.boundingBox())!;
    // The tab lies over the menu's left edge; at every point they share, the
    // menu is on top.
    const x0 = Math.max(tb.x, mb.x) + 1;
    const x1 = Math.min(tb.x + tb.width, mb.x + mb.width) - 1;
    expect(x1, "the tab and the menu overlap (else this test checks nothing)").toBeGreaterThan(x0);
    for (const x of [x0, (x0 + x1) / 2, x1]) {
      const onTop = await page.evaluate(({ x, y }) => {
        const hit = document.elementFromPoint(x, y);
        return !!hit?.closest('[data-testid="palette-compact-flyout"]');
      }, { x, y: tb.y + tb.height / 2 });
      expect(onTop, `the menu is topmost at x=${x}`).toBe(true);
    }
    // Closed, the tab is there again.
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await tab.click();
    await expect(page.getByPlaceholder("Search components…")).toBeVisible();
  });

  test("#625: an add that fails isn't in Recently Used; one that works is", async ({ page }) => {
    await open(page);
    // #706: recorded with the time each was added.
    const recents = () => page.evaluate(() =>
      (JSON.parse(localStorage.getItem("psyneuview_palette_recents") ?? "[]") as { type: string }[]).map((e) => e.type));
    expect(await recents()).toEqual([]);
    const pane = (await page.locator(".react-flow__pane").boundingBox())!;
    const spot = { x: pane.x + pane.width * 0.2, y: pane.y + pane.height * 0.8 };

    // The server refuses the add.
    await page.route("**/api/model/structural-change", (r) =>
      r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ detail: "refused for the test" }) }),
    );
    await (await search(page, "DDM")).click();
    const refused = page.waitForResponse((r) => r.url().endsWith("/api/model/structural-change"));
    await page.mouse.click(spot.x, spot.y);
    await refused;
    await expect(page.getByText(/Failed to add node: refused for the test/)).toBeVisible();
    expect(await recents()).toEqual([]);
    await page.getByPlaceholder("Search components…").fill("");
    await expect(page.getByText("Recently Used", { exact: false })).toHaveCount(0);
    // #696: refused, the pick stays (Keep placing); Esc ends it before the next pick.
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("place-component-hint")).toHaveCount(0);

    // The same add, now allowed, is recorded.
    await page.unroute("**/api/model/structural-change");
    await (await search(page, "DDM")).click();
    const done = page.waitForResponse((r) => r.url().endsWith("/api/model/structural-change") && r.ok());
    await page.mouse.click(spot.x, spot.y);
    await done;
    await expect(page.locator('.react-flow__node[data-id^="New_DDM"]').first()).toBeVisible({ timeout: 30_000 });
    await expect.poll(recents).toEqual(["DDM"]);
  });

  test("#626: each kind of component has its own, accurate tooltip", async ({ page }) => {
    await open(page, { extra: { "psyneuview.graph.showPorts": "true" } });
    const placeOnGraph = "drag onto the graph, or click it and then click where it goes";
    // #608 decisions 3 and 10: the class name, in the panel's own tooltip (data-tip).
    await expect(await search(page, "TransferMechanism")).toHaveAttribute("data-tip", `TransferMechanism — ${placeOnGraph}`);
    await expect(await search(page, "Composition")).toHaveAttribute("data-tip", `Composition — ${placeOnGraph}`);
    await expect(await search(page, "Linear")).toHaveAttribute(
      "data-tip", "Linear — drag onto a mechanism, or click it and then click a mechanism",
    );
    await expect(await search(page, "MappingProjection")).toHaveAttribute(
      "data-tip", "MappingProjection — click it, then click the two nodes it connects (or drag it onto one of them, then click the other)",
    );
    // Ports aren't in the panel (#619).
  });

  test("#627: the small controls have names and 24 px hit areas", async ({ page }) => {
    await open(page);
    // ◧ in the graph toolbar went (#608 decision 2); the edge tab folds the panel.
    await expect(page.getByTestId("palette-toggle")).toHaveCount(0);
    // The search box.
    await expect(page.getByRole("textbox", { name: "Search components" })).toBeVisible();
    // The favourite star, whose look is unchanged (still a 14 px glyph box).
    const r = await search(page, "TransferMechanism");
    await r.hover();
    const star = r.getByTestId("palette-fav-star");
    const sb = (await star.boundingBox())!;
    expect(sb.height).toBeLessThan(24);
    const s = await hitArea(star);
    expect(s.width, "star hit width").toBeGreaterThanOrEqual(24);
    expect(s.height, "star hit height").toBeGreaterThanOrEqual(24);
    await star.click({ position: { x: sb.width / 2, y: -4 } });
    await expect(star).toHaveAttribute("data-starred", "true");
    // The strip menu's ✕. (A search left in the box would show its results
    // in the strip instead of the categories.)
    await page.getByPlaceholder("Search components…").fill("");
    await page.getByTestId("palette-fold").click();
    await expect(page.getByTestId("palette-strip-expand")).toBeVisible();
    await page.locator('[data-testid="palette-category"][data-category="mechanisms"]').click();
    const close = page.getByRole("button", { name: "Close menu" });
    await expect(close).toBeVisible();
    await expect(close).toHaveAttribute("data-tip", "Close menu");
    const c = await hitArea(close);
    expect(c.width, "✕ hit width").toBeGreaterThanOrEqual(24);
    expect(c.height, "✕ hit height").toBeGreaterThanOrEqual(24);
    await close.click();
    await expect(page.getByTestId("palette-compact-flyout")).toHaveCount(0);
  });

  test("#629: the shortcuts setting's help counts the strip's menus", async ({ page }) => {
    await open(page, { start: "strip", extra: { "psyneuview.graph.showPorts": "true" } });
    // #619, #770: five, with Show ports on too: Ports left the panel.
    await expect(page.getByTestId("palette-category")).toHaveCount(5);
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-section-appearance").click();
    const setting = page.getByTestId("setting-components-strip-shortcuts").locator("xpath=..");
    await expect(setting).toContainText("the five category menus");
    await expect(setting).not.toContainText("four");
  });
});
