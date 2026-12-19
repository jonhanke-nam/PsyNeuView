// TEMPORARY (#744): does the view still move after show_graph's curves are all
// drawn? Logs, per run, the view changes after that moment. Removed before merging.
import { mutatingTest as test, expect } from "./test-base";

for (const rate of [1, 4, 20]) {
  test(`view after Like show_graph, CPU x${rate}`, async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("app-toolbar")).toBeVisible({ timeout: 30000 });
    await page.getByTestId("open-menu").click();
    await page.getByTestId("file-menu-open").click();
    await page.getByText("Stroop — Basic", { exact: true }).first().click();
    await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60000 });
    const total = await page.locator(".react-flow__edge").count();
    await page.evaluate((total) => {
      const w = window as any;
      w.__744 = { curvedAt: 0, changes: [] as string[] };
      const vp = document.querySelector(".react-flow__viewport") as HTMLElement;
      const t0 = performance.now();
      new MutationObserver(() => {
        if (!w.__744.curvedAt && document.querySelectorAll(".react-flow__edge path.pnv-edge-showgraph").length === total)
          w.__744.curvedAt = performance.now() - t0;
      }).observe(document.querySelector(".react-flow")!, { subtree: true, attributes: true, childList: true });
      new MutationObserver(() => {
        w.__744.changes.push(`${Math.round(performance.now() - t0)}:${vp.style.transform}`);
      }).observe(vp, { attributes: true, attributeFilter: ["style"] });
    }, total);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    await page.locator('select:has(option[value="showgraph"])').selectOption("showgraph");
    await expect(page.locator(".react-flow__edge path.pnv-edge-showgraph")).toHaveCount(total, { timeout: 60000 });
    await page.waitForTimeout(3000);
    const r = await page.evaluate(() => (window as any).__744);
    const late = r.changes.filter((c: string) => Number(c.split(":")[0]) > r.curvedAt);
    console.log(`[744 x${rate}] curvedAt=${Math.round(r.curvedAt)} lateViewChanges=${late.length} ${late.slice(0, 4).join(" ; ")}`);
  });
}
