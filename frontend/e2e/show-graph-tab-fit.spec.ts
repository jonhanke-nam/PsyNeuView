/**
 * #526: the show_graph tab's picture fills and centres in the panel.
 *
 * It used to sit small in the top-left corner at a fixed 50%, and Fit only
 * set 50% again. Now a picture is fitted to the panel when it arrives
 * (proportions kept, a small margin), centred both ways, re-fitted when the
 * panel changes size, and 100% shows it at actual size, centred. Checked on
 * a small model (TD Learning) and a large one (EGO).
 *
 * The picture comes from Graphviz's `dot` program on the backend. Where
 * there is none (CI's browser jobs, #433), the request fails and this spec
 * answers it with a plain stand-in SVG of a similar size, so the placement
 * is still checked; with Graphviz it uses show_graph's real picture.
 */
import type { Page, Route } from "@playwright/test";
import { readOnlyTest as test, expect } from "./test-base";
import { openModel } from "./showGraphViews";
import path from "path";

/** Review pictures, only when asked for (SHOW_GRAPH_FIT_SHOTS=<dir>). */
async function reviewShot(page: Page, name: string) {
  const dir = process.env.SHOW_GRAPH_FIT_SHOTS;
  if (dir) await page.screenshot({ path: path.join(dir, `${name}.png`) });
}

/** A stand-in for show_graph's picture, `w` x `h` points, as Graphviz writes them. */
function standIn(w: number, h: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}pt" height="${h}pt" viewBox="0 0 ${w} ${h}">
<g class="graph"><rect x="0" y="0" width="${w}" height="${h}" fill="white" stroke="black"/>
<ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 4}" ry="${h / 4}" fill="none" stroke="red"/></g></svg>`;
}

/** Answer the picture request with the backend's picture, or a stand-in when it can't draw one. */
async function pictureOrStandIn(page: Page, size: { w: number; h: number }) {
  await page.unroute("**/api/model/show-graph");
  await page.route("**/api/model/show-graph", async (route: Route) => {
    if ((route.request().postData() || "").includes('"format":"dot"')) return route.fallback();
    const response = await route.fetch();
    if (response.ok()) return route.fulfill({ response });
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ svg: standIn(size.w, size.h) }) });
  });
}

interface Placement {
  panel: { left: number; top: number; right: number; bottom: number; width: number; height: number };
  picture: { left: number; top: number; right: number; bottom: number; width: number; height: number };
  zoom: number;
}

/** Where the picture sits in the panel, and the zoom readout. */
async function placement(page: Page): Promise<Placement> {
  const viewport = page.getByTestId("show-graph-viewport");
  const panel = await viewport.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  });
  const picture = await viewport.locator("svg").first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  });
  const zoom = Number((await page.getByTestId("show-graph-zoom").textContent())!.replace("%", ""));
  return { panel, picture, zoom };
}

const margins = (p: Placement) => ({
  left: p.picture.left - p.panel.left,
  right: p.panel.right - p.picture.right,
  top: p.picture.top - p.panel.top,
  bottom: p.panel.bottom - p.picture.bottom,
});

/** Centred both ways, within a few pixels. */
function expectCentred(p: Placement) {
  const m = margins(p);
  expect(Math.abs(m.left - m.right), `left ${m.left} vs right ${m.right}`).toBeLessThanOrEqual(3);
  expect(Math.abs(m.top - m.bottom), `top ${m.top} vs bottom ${m.bottom}`).toBeLessThanOrEqual(3);
}

/** Fitted: fills the panel on one axis (a small margin each side), inside it on the other. */
function expectFitted(p: Placement) {
  expectCentred(p);
  const m = margins(p);
  const tight = Math.min(m.left, m.top);
  expect(tight, `tightest margin ${tight}`).toBeGreaterThanOrEqual(4);
  expect(tight, `tightest margin ${tight}`).toBeLessThanOrEqual(20);
  expect(Math.min(m.left, m.right, m.top, m.bottom)).toBeGreaterThanOrEqual(4);
}

async function showPicture(page: Page) {
  const picture = page.waitForResponse(
    (r) => r.url().includes("/api/model/show-graph") && !(r.request().postData() || "").includes('"format":"dot"'),
    { timeout: 90_000 },
  );
  await page.getByTestId("tab-show_graph").click();
  await picture;
  await expect(page.getByTestId("show-graph-viewport").locator("svg").first()).toBeVisible({ timeout: 30_000 });
}

const MODELS = [
  { name: "TD Learning (small)", file: "reference_models/MontagueDayanSejnowski96.py", standIn: { w: 120, h: 100 }, slug: "td-learning" },
  { name: "EGO (large)", file: "reference_models/Giallanza2024_ego_study2.py", standIn: { w: 1800, h: 700 }, slug: "ego" },
];

for (const model of MODELS) {
  test(`show_graph tab: ${model.name} fills and centres, Fit and 100% centre it, a resize re-fits @ci`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await pictureOrStandIn(page, model.standIn);
    await page.goto("/");
    await expect(page.getByTestId("app-toolbar")).toBeVisible({ timeout: 30_000 });
    await openModel(page, model.file);
    await showPicture(page);

    // Fitted and centred as it arrives.
    await expect.poll(async () => margins(await placement(page)).left, { timeout: 10_000 }).toBeGreaterThan(0);
    const first = await placement(page);
    expectFitted(first);
    expect(first.zoom).not.toBe(50);
    await reviewShot(page, `${model.slug}-1-arrived`);

    // 100%: actual size, centred.
    await page.getByTestId("show-graph-actual-size").click();
    await expect(page.getByTestId("show-graph-zoom")).toHaveText("100%");
    const actual = await placement(page);
    expectCentred(actual);
    await reviewShot(page, `${model.slug}-2-actual-size`);
    // The fitted readout was the real scale: fitted size over actual size.
    expect(Math.round((100 * first.picture.width) / actual.picture.width)).toBe(first.zoom);

    // Fit: back to filling the panel, with the real percentage.
    await page.getByTestId("show-graph-fit").click();
    const fitted = await placement(page);
    expectFitted(fitted);
    expect(fitted.zoom).toBe(first.zoom);

    // Make the bottom panel taller: it re-fits to the new size.
    const line = page.getByTestId("bottom-panel-handle").getByRole("separator", { name: "Resize the Inspector panel" });
    await line.focus();
    for (let i = 0; i < 25; i++) await page.keyboard.press("ArrowUp");
    await expect.poll(async () => (await placement(page)).panel.height).toBeGreaterThan(fitted.panel.height + 20);
    await expect.poll(async () => {
      const p = await placement(page);
      const m = margins(p);
      return Math.abs(m.top - m.bottom) <= 3 && Math.abs(m.left - m.right) <= 3;
    }).toBe(true);
    expectFitted(await placement(page));
    await reviewShot(page, `${model.slug}-3-taller-panel`);

    // And the window narrower.
    await page.setViewportSize({ width: 1100, height: 1000 });
    await expect.poll(async () => (await placement(page)).panel.width).toBeLessThan(fitted.panel.width - 100);
    await expect.poll(async () => {
      const m = margins(await placement(page));
      return Math.abs(m.left - m.right) <= 3 && Math.abs(m.top - m.bottom) <= 3 && Math.min(m.left, m.top) <= 20;
    }).toBe(true);
    expectFitted(await placement(page));
    await reviewShot(page, `${model.slug}-4-narrower-window`);

    // Zoomed by the user: a refreshed picture keeps their view.
    await page.getByTestId("show-graph-zoom-in").click();
    const theirs = await page.getByTestId("show-graph-zoom").textContent();
    const again = page.waitForResponse(
      (r) => r.url().includes("/api/model/show-graph") && !(r.request().postData() || "").includes('"format":"dot"'),
      { timeout: 90_000 },
    );
    await page.getByRole("button", { name: "Refresh" }).click();
    await again;
    await expect(page.getByRole("button", { name: "Refresh" })).toBeEnabled({ timeout: 30_000 });
    await expect(page.getByTestId("show-graph-zoom")).toHaveText(theirs!);
  });
}
