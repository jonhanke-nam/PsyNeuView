/**
 * Run panel, inputs arranged by node: each node's header sticks just below
 * the sticky Run row while its trials scroll past, and the next node's
 * header pushes it up (#363).
 *
 * Loads the two-input-nodes fixture, adds trials until the inputs scroll,
 * then scrolls step by step and checks that the header of the node showing
 * below the Run row sits exactly at the Run row's bottom (within 1 px),
 * never above it.
 *
 * A control in a node's box scrolled into view stops below that node's
 * sticky header, not under it: the Paste CSV toggle, scrolled up to just
 * under the Run row, can still be seen and clicked (a walkthrough's click
 * on it timed out with the header in the way). And in a panel too short
 * for both, the Run row stops pinning, so the inputs can still be reached.
 */
import { mutatingTest as test, expect } from "./test-base";
import { fixturePath } from "./fixtures";
import type { Page } from "@playwright/test";

const NODES = ["input_a", "input_b"];

type Box = { top: number; bottom: number };

async function measure(page: Page) {
  return page.evaluate((nodes) => {
    const box = (el: Element | null): Box | null => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom };
    };
    const q = (id: string) => document.querySelector(`[data-testid="${id}"]`);
    return {
      run: box(q("run-sticky-row"))!,
      nodes: nodes.map((n) => ({
        name: n,
        block: box(q(`run-input-${n}`))!,
        header: box(q(`run-input-header-${n}`))!,
      })),
    };
  }, NODES);
}

test.describe("Run panel sticky node headers (#363)", { tag: "@ci" }, () => {
  test("arranged by node, the current node's header stays just below the Run row", async ({ page }) => {
    test.setTimeout(120_000);
    // Tall enough that the Run row pins: in a shorter window the panel has
    // no room for inputs below it, and the row scrolls away instead.
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.goto("/");

    await page.getByRole("button", { name: /Open/ }).first().click();
    await page.getByRole("button", { name: "Open from path…" }).click();
    const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
    await prompt.fill(fixturePath("two_input_nodes"));
    await prompt.press("Enter");
    await expect(page.getByText("two_input_nodes.py").first()).toBeVisible({ timeout: 30_000 });

    await page.getByRole("button", { name: "Run", exact: true }).click();
    const panel = page.getByTestId("run-panel");
    await expect(panel.getByRole("button", { name: /Run Model/ })).toBeVisible();
    await page.getByRole("button", { name: "By node", exact: true }).click();

    // Enough trials that each node's block is taller than the panel.
    const add = panel.getByRole("button", { name: "+ Add trial" });
    for (let i = 0; i < 24; i++) await add.click();
    await expect(panel.getByTestId("run-input-input_b")).toContainText("Trial 25");

    const { scrollHeight, clientHeight } = await panel.evaluate((el) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    }));
    expect(scrollHeight).toBeGreaterThan(clientHeight + 200);

    const seen = new Set<string>();
    for (let y = 0; y <= scrollHeight - clientHeight; y += 40) {
      await panel.evaluate((el, top) => (el.scrollTop = top), y);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
      const m = await measure(page);
      // The current node: its block reaches past the Run row's bottom with
      // room for its whole header (otherwise the next header is pushing it).
      const current = m.nodes.find(
        (n) =>
          n.block.top <= m.run.bottom &&
          n.block.bottom - (n.header.bottom - n.header.top) >= m.run.bottom + 1,
      );
      if (!current) continue;
      seen.add(current.name);
      expect(current.header.top, `${current.name} header at scrollTop ${y}`).toBeGreaterThanOrEqual(m.run.bottom - 1);
      expect(Math.abs(current.header.top - m.run.bottom), `${current.name} header at scrollTop ${y}`).toBeLessThanOrEqual(1);
    }
    // Both nodes took their turn stuck below the Run row.
    expect([...seen].sort()).toEqual(NODES);
  });

  async function openByNode(page: Page, trials: number) {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.goto("/");
    await page.getByRole("button", { name: /Open/ }).first().click();
    await page.getByRole("button", { name: "Open from path…" }).click();
    const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
    await prompt.fill(fixturePath("two_input_nodes"));
    await prompt.press("Enter");
    await expect(page.getByText("two_input_nodes.py").first()).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Run", exact: true }).click();
    const panel = page.getByTestId("run-panel");
    await expect(panel.getByRole("button", { name: /Run Model/ })).toBeVisible();
    await page.getByRole("button", { name: "By node", exact: true }).click();
    const add = panel.getByRole("button", { name: "+ Add trial" });
    for (let i = 1; i < trials; i++) await add.click();
    await expect(panel.getByTestId("run-input-input_b")).toContainText(`Trial ${trials}`);
    return panel;
  }

  test("a control scrolled into view stops below its node's header", async ({ page }) => {
    test.setTimeout(120_000);
    const panel = await openByNode(page, 25);
    const card = panel.getByTestId("run-input-input_a");
    // Scrolled into view the way a focus or a link does, the Paste CSV toggle
    // stops below input_a's sticky header, not under it.
    await card.locator("summary").evaluate((el) => el.scrollIntoView({ block: "start" }));
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
    const header = await card.getByTestId("run-input-header-input_a").boundingBox();
    const summary = await card.locator("summary").boundingBox();
    expect(summary!.y, "the toggle sits below its node's header").toBeGreaterThanOrEqual(header!.y + header!.height - 1);
    await card.getByText("Paste CSV").click({ timeout: 5_000 });
    await expect(card.locator("textarea")).toBeVisible();
  });

  test("in a short panel the Run row scrolls away, so Paste CSV can be reached", async ({ page }) => {
    test.setTimeout(120_000);
    const panel = await openByNode(page, 1);
    await expect(panel).toHaveAttribute("data-run-row-pinned", "true");
    // The dock dragged low: the Run row would take most of what is left.
    const row = await panel.getByTestId("run-sticky-row").boundingBox();
    await panel.evaluate((el, h) => (el.style.height = `${h}px`), Math.round(row!.height + 30));
    await expect(panel).toHaveAttribute("data-run-row-pinned", "false");
    const card = panel.getByTestId("run-input-input_a");
    await card.getByText("Paste CSV").click({ timeout: 5_000 });
    await expect(card.locator("textarea")).toBeVisible();
  });
});
