// TEMPORARY (#744): the show_graph drag test with the page's CPU throttled, logging
// the view and the dragged node's place around the drag. Removed before merging.
import { mutatingTest as test, expect } from "./test-base";

for (const rate of [4, 10, 20]) {
  test(`drag after Like show_graph, CPU x${rate}`, async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("app-toolbar")).toBeVisible({ timeout: 30000 });
    await page.getByTestId("open-menu").click();
    await page.getByTestId("file-menu-open").click();
    await page.getByText("Stroop — Basic", { exact: true }).first().click();
    await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60000 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate });

    const curved = page.locator(".react-flow__edge path.pnv-edge-showgraph");
    const edges = page.locator(".react-flow__edge");
    await page.locator('select:has(option[value="showgraph"])').selectOption("showgraph");
    const total = await edges.count();
    await expect(curved).toHaveCount(total, { timeout: 60000 });

    const vp = () => page.locator(".react-flow__viewport").evaluate((el) => (el as HTMLElement).style.transform);
    const pos = () => page.locator('.react-flow__node[data-id="color_input"]').evaluate((el) => (el as HTMLElement).style.transform);
    const node = page.locator('.react-flow__node[data-id="color_input"]');
    const log: string[] = [];
    log.push(`curved-ok vp=${await vp()} node=${await pos()}`);
    const box = (await node.boundingBox())!;
    log.push(`box=${JSON.stringify(box)} vp=${await vp()}`);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const under = await page.evaluate(([x, y]) => {
      const el = document.elementFromPoint(x, y);
      return el?.closest(".react-flow__node")?.getAttribute("data-id") ?? el?.className?.toString() ?? "none";
    }, [box.x + box.width / 2, box.y + box.height / 2]);
    log.push(`before-down vp=${await vp()} under=${under}`);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 160, box.y + box.height / 2 + 40, { steps: 8 });
    await page.mouse.up();
    log.push(`after-up vp=${await vp()} node=${await pos()}`);
    let n = -1;
    try {
      await expect(curved).toHaveCount(total - 1, { timeout: 10000 });
      n = total - 1;
    } catch {
      n = await curved.count();
    }
    log.push(`final curved=${n}/${total} vp=${await vp()} node=${await pos()}`);
    console.log(`[744 x${rate}] ` + log.join(" | "));
    expect(n).toBe(total - 1);
  });
}
