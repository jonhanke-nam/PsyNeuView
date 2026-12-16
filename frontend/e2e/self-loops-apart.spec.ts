/**
 * Two nodes' self-loops keep clear of each other (#771).
 *
 * A loop kept off the other lines and the other nodes (#464), but knew nothing
 * of other loops, so two recurrent nodes side by side could draw theirs on top
 * of each other. Here EARLY's loop goes on its right, as show_graph's does,
 * and LATER's can only go on its left, towards EARLY's: a plain node stands
 * close on its right. In Custom, on positions saved beside the model.
 *
 * Also in a graph with no other line: there a loop was placed by a first
 * guess that looked at nothing, and LATER's went on the plain node.
 */
import { mutatingTest as test, expect, closePalette } from "./test-base";
import { openModel, settledBoxes } from "./showGraphViews";
import { LOOP_LINE_CLEARANCE, pathPoints } from "../src/utils/selfLoop";
import type { Page } from "@playwright/test";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";

const LOOPS_ONLY = `import psyneulink as pnl

early = pnl.RecurrentTransferMechanism(name='EARLY', input_shapes=2)
later = pnl.RecurrentTransferMechanism(name='LATER', input_shapes=2)
plain = pnl.TransferMechanism(name='PLAIN', input_shapes=2)

comp = pnl.Composition(name='comp')
comp.add_node(early)
comp.add_node(later)
comp.add_node(plain)
`;
const WITH_A_LINE = `${LOOPS_ONLY}
away = pnl.TransferMechanism(name='AWAY', input_shapes=2)
comp.add_linear_processing_pathway([plain, away])
`;

/** Each self-loop's points by its node, in flow units, once two reads agree. */
async function loops(page: Page) {
  const read = () =>
    page
      .getByTestId("graph-canvas")
      .locator('path.react-flow__edge-path[data-self-loop="true"]')
      .evaluateAll((ps) => ps.map((p) => [(p.getAttribute("data-ends") ?? "").split("\u0000")[0], p.getAttribute("d") ?? ""]));
  let last = await read();
  await expect
    .poll(async () => {
      const now = await read();
      const same = JSON.stringify(now) === JSON.stringify(last);
      last = now;
      return same && now.length;
    }, { intervals: [400], timeout: 15_000 })
    .toBe(2);
  return new Map(last.map(([node, d]) => [node, pathPoints(d, 2)]));
}

for (const [graph, MODEL] of [["with another line in the graph", WITH_A_LINE], ["with no other line", LOOPS_ONLY]] as const) {
  test(`two recurrent nodes side by side, ${graph}: neither's loop touches the other's`, { tag: "@ci" }, async ({ page }) => {
    const dir = mkdtempSync(path.join(tmpdir(), "loops771-"));
    const bare = path.join(dir, "sizes771.py");
    writeFileSync(bare, MODEL);
    await page.goto("/");
    await closePalette(page);
    await openModel(page, bare);

    // The nodes' own sizes depend on the machine's fonts: space them by what
    // they are here. 48 between the two, 16 to the plain node.
    const size = async (id: string) =>
      page.locator(`.react-flow__node[data-id="${id}"]`).evaluate((e) => ({ w: (e as HTMLElement).offsetWidth, h: (e as HTMLElement).offsetHeight }));
    const [early, later, plain] = [await size("EARLY"), await size("LATER"), await size("PLAIN")];
    const at = (x: number, h: number) => ({ x, y: 200 - h / 2 });
    const placed = path.join(dir, "placed771.py");
    writeFileSync(placed, MODEL);
    writeFileSync(
      path.join(dir, "placed771.pnlview.json"),
      JSON.stringify({
        version: 1,
        positions: {
          early: at(0, early.h),
          later: at(early.w + 48, later.h),
          plain: at(early.w + 48 + later.w + 16, plain.h),
          away: at(early.w + 48 + later.w + 16, plain.h - 800),
        },
      }),
    );
    await openModel(page, placed);
    await expect(page.getByRole("button", { name: /^Layout: Custom$/ })).toBeVisible();
    await settledBoxes(page);

    const drawn = await loops(page);
    const [a, b] = [drawn.get("EARLY")!, drawn.get("LATER")!];
    // The case under test: the two loops face each other across the gap.
    expect(Math.max(...a.map((p) => p.x)), "EARLY's loop is on its right").toBeGreaterThan(early.w + 10);
    expect(Math.min(...b.map((p) => p.x)), "LATER's loop is on its left").toBeLessThan(early.w + 48 - 10);
    const apart = Math.min(...a.map((p) => Math.min(...b.map((q) => Math.hypot(p.x - q.x, p.y - q.y)))));
    expect(apart, "the gap between the two loops").toBeGreaterThanOrEqual(LOOP_LINE_CLEARANCE - 0.5);
  });
}
