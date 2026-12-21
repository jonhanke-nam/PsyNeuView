/**
 * Opening a model in show_graph's arrangement asks for it once (#965).
 *
 * With that layout picked, a load also asks show_graph about the model, and
 * names the composition the page has open so its answer is ready too (#27).
 * Opening a new model named the previous model's composition: EGO's load,
 * opened from Stroop, asked about `stroop_model`. Opening EGO from Stroop must
 * send one load, naming no composition of Stroop's, and show_graph's own
 * request must then be answered from that load.
 */
import type { Request } from "@playwright/test";
import { readOnlyTest as test, expect, layoutStyleControl } from "./test-base";
import { modelBuildsDone, openModel } from "./showGraphViews";

test("Opening EGO from Stroop in show_graph's arrangement loads it once (#965)", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(3 * 60_000);
  await page.goto("/");
  await openModel(page, "demos/simple_stroop.py");
  await layoutStyleControl(page).selectOption("showgraph");
  await modelBuildsDone(page);

  const asked: Request[] = [];
  page.on("request", (r) => {
    if (/\/api\/model\/(load|show-graph)\b/.test(r.url())) asked.push(r);
  });
  await openModel(page, "reference_models/Giallanza2024_ego_study2.py");
  await modelBuildsDone(page);

  const loads = asked.filter((r) => r.url().includes("/api/model/load"));
  expect(loads.length, "loads sent to open EGO").toBe(1);
  const body = JSON.parse(loads[0].postData() ?? "{}");
  expect(body.file_path).toContain("Giallanza2024_ego_study2.py");
  expect(body.show_graph, "asks show_graph about EGO while loading it").toBeTruthy();
  expect(body.show_graph.composition, "no composition left over from Stroop").toBeUndefined();

  // show_graph's own request is answered from that load, without building EGO again.
  const asks = asked.filter((r) => r.url().includes("/api/model/show-graph"));
  for (const r of asks) expect(JSON.parse(r.postData() ?? "{}").composition_name).toBe("EGO_comp");
});
