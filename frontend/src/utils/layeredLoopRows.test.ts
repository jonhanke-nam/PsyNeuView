/**
 * Layered gives a loop's nodes rows of their own (#915).
 *
 * On the Stroop horse race and Botvinick, every node of the final loop is
 * marked an OUTPUT. Layered used to anchor them all to the outputs' row and
 * rank the loop's arrows against each other: TASK ended up on top and
 * RESPONSE in the middle. Now, as in Like show_graph (#860), the inputs are on
 * the bottom row, the nodes the inputs feed on a middle row, and RESPONSE, the
 * loop's furthest node, on top.
 */
import { describe, expect, it } from "vitest";
import type { Node } from "@xyflow/react";
import { laidOut, REFERENCE_MODELS } from "./__fixtures__/referenceGraphs";
import { ioRowViolations, sizeOf } from "./ioRows";

const label = (n: Node) => (n.data as { label?: string }).label ?? n.id;
const centre = (n: Node) => n.position.y + sizeOf(n).h / 2;

/** The top-level mechanisms' names, row by row from the top (centres within 20px share a row). */
function rows(nodes: Node[]): string[][] {
  const mechs = nodes.filter((n) => n.type === "mechanismNode" && !n.parentId && !n.hidden).sort((a, b) => centre(a) - centre(b));
  const out: { y: number; names: string[] }[] = [];
  for (const n of mechs) {
    const last = out[out.length - 1];
    if (last && Math.abs(centre(n) - last.y) < 20) last.names.push(label(n));
    else out.push({ y: centre(n), names: [label(n)] });
  }
  return out.map((r) => r.names.sort());
}

describe("Layered on a model with a loop (#915)", () => {
  it("horse race: inputs on the bottom, the layers and TASK in the middle, RESPONSE on top", () => {
    expect(rows(laidOut("Cohen_Huston1994_horse_race", "layered"))).toEqual([
      ["RESPONSE"],
      ["COLORS HIDDEN", "TASK", "WORDS HIDDEN"],
      ["COLORS_INPUT", "TASK_INPUT", "WORDS_INPUT"],
    ]);
  });

  it("Botvinick: the same three rows", () => {
    expect(rows(laidOut("Botvinick_conflict_monitoring_model", "layered"))).toEqual([
      ["RESPONSE"],
      ["COLOR HIDDEN", "TASK DEMAND", "WORD HIDDEN"],
      ["COLOR INPUT", "TASK INPUT", "WORD INPUT"],
    ]);
  });

  // The loop's arrows along the middle row stay short: TASK sits between the
  // two layers it trades arrows with, not at the end, where its two lines to
  // the far layer took one course round the near one (nothing-hidden, #389).
  it.each([
    ["Cohen_Huston1994_horse_race", ["WORDS HIDDEN", "TASK", "COLORS HIDDEN"]],
    ["Botvinick_conflict_monitoring_model", ["WORD HIDDEN", "TASK DEMAND", "COLOR HIDDEN"]],
  ])("%s: the task node sits between the two layers", (name, middle) => {
    const nodes = laidOut(name, "layered");
    const x = (l: string) => nodes.find((n) => label(n) === l)!.position.x;
    const order = [...middle].sort((a, b) => x(a) - x(b));
    expect([order, [...order].reverse()]).toContainEqual(middle);
  });

  it.each(REFERENCE_MODELS)("%s: Layered keeps inputs on the bottom and outputs on top", (name) => {
    expect(ioRowViolations(laidOut(name, "layered"))).toEqual([]);
  });
});
