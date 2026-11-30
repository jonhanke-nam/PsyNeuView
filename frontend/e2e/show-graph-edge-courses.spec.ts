import { mutatingTest as test, expect, fitGraph } from "./test-base";

/**
 * #23: in the "Like show_graph" layout, edges follow show_graph's own courses
 * (marked `pnv-edge-showgraph`), and a node moved by hand hands its edges back
 * to normal routing while the others keep theirs.
 */
test("Like show_graph draws edges along show_graph's courses until a node moves @ci", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("app-toolbar")).toBeVisible({ timeout: 30000 });
  await page.getByRole("button", { name: /Open/ }).first().click();
  await page.getByText("Stroop — Basic", { exact: true }).first().click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60000 });

  const curved = page.locator(".react-flow__edge path.pnv-edge-showgraph");
  const edges = page.locator(".react-flow__edge");
  await expect(curved).toHaveCount(0);

  // The layout asks show_graph, and its answer redraws the graph and moves
  // the nodes to show_graph's places. A drag started before that, or at a
  // node still moving there, misses the node (#468: on a slow CI runner the
  // test pressed where the node had been). Wait for the answer, then for
  // the node to stand still.
  const answered = page.waitForResponse((r) => r.url().includes("/api/model/show-graph"), { timeout: 60000 });
  await page.locator('select:has(option[value="showgraph"])').selectOption("showgraph");
  await answered;
  const node = page.locator('.react-flow__node[data-id="color_input"]');
  await expect(node).toBeVisible({ timeout: 20000 });
  let last = "";
  await expect
    .poll(async () => {
      const b = JSON.stringify(await node.boundingBox());
      const still = b === last;
      last = b;
      return still;
    }, { timeout: 20000, intervals: [250] })
    .toBe(true);
  // The whole graph in view: the new places can put a node under the
  // toolbar, where a press lands on the toolbar (#468, on the CI runner).
  await fitGraph(page);
  last = "";
  await expect
    .poll(async () => {
      const b = JSON.stringify(await node.boundingBox());
      const still = b === last;
      last = b;
      return still;
    }, { timeout: 20000, intervals: [250] })
    .toBe(true);
  // Every Stroop projection is one show_graph draws.
  const total = await edges.count();
  expect(total).toBeGreaterThan(0);
  await expect(curved).toHaveCount(total, { timeout: 30000 });

  // Drag one input node aside: its one edge goes back to normal routing.
  const box = (await node.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 160, box.y + box.height / 2 + 40, { steps: 8 });
  await page.mouse.up();
  await expect(curved).toHaveCount(total - 1);

  // Any other layout clears the courses.
  await page.locator('select:has(option[value="showgraph"])').selectOption("layered");
  await expect(curved).toHaveCount(0);
});
