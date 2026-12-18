/**
 * #864: the show_graph tab is on its way out. It is the last tab, its label
 * stays muted, it is tagged "(to be removed)", and it says why on hover and
 * in a line at its top. It still opens and draws, as before. There is no
 * Style tab (#863 made it a menu).
 */
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { readOnlyTest as test, expect } from "./test-base";
import { fixturePath } from "./fixtures";
import { tip } from "./tip";

const NOTE = "PsyNeuLink's own drawing, kept for comparison with the graph. It will be removed in a later version.";

test("the show_graph tab is last, muted, tagged (to be removed), and still draws", { tag: "@ci" }, async ({ page }) => {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "showgraph-864-"));
  const model = path.join(dir, "two_mech_projection.py");
  writeFileSync(model, readFileSync(fixturePath("two_mech_projection"), "utf8"));

  await page.goto("/");
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(model);
  await prompt.press("Enter");
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });

  const bar = page.locator('[data-pnv-where="Bottom tabs"]');
  const tab = page.getByTestId("tab-show_graph");

  // Last of the tabs.
  const ids = await bar.locator('button[data-testid^="tab-"]').evaluateAll((els) =>
    els.map((el) => el.getAttribute("data-testid")),
  );
  expect(ids[ids.length - 1]).toBe("tab-show_graph");
  // #863: Style is the Graph Style ▾ menu now, not a tab.
  expect(ids).not.toContain("tab-style");
  // #868: Run, Learn and Run State are the one Execution tab now.
  for (const old of ["tab-run", "tab-learn", "tab-run-state"]) expect(ids).not.toContain(old);

  // Tagged, with the reason as its tooltip and in its name.
  await expect(tab).toHaveText("show_graph(to be removed)");
  await expect(page.getByTestId("tab-show_graph-tag")).toHaveText("(to be removed)");
  await expect(tab).toHaveAttribute("aria-label", "show_graph (to be removed)");
  await expect(bar.locator(tip(NOTE, { exact: true }))).toHaveCount(1);

  // Muted like an unchosen tab, at the same size.
  const look = (id: string) =>
    page.getByTestId(id).evaluate((el) => {
      const s = getComputedStyle(el);
      return { color: s.color, fontSize: s.fontSize };
    });
  const inspector = await look("tab-inspector");
  await page.getByTestId("tab-execution").click();
  const unchosen = await look("tab-inspector");
  expect(await look("tab-show_graph")).toEqual(unchosen);
  expect(inspector.fontSize).toBe(unchosen.fontSize);

  // Chosen, it still opens, says why it is there, and draws (muted even then).
  const picture = page.waitForResponse(
    (r) => r.url().includes("/api/model/show-graph") && !(r.request().postData() || "").includes('"format":"dot"'),
    { timeout: 60_000 },
  );
  await tab.click();
  await expect(page.getByTestId("show-graph-retiring-note")).toHaveText(NOTE);
  expect((await look("tab-show_graph")).color).toBe(unchosen.color);
  const response = await picture;
  if (!response.ok()) {
    const detail = String((await response.json().catch(() => ({})))?.detail ?? "");
    test.skip(/graphviz|executable|dot/i.test(detail), `no Graphviz programs here: ${detail.slice(0, 120)}`);
  }
  expect(response.ok()).toBe(true);
  await expect(page.locator("svg g.node").first()).toBeVisible({ timeout: 30_000 });
});
