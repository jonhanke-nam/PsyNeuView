/**
 * Like show_graph matches PsyNeuLink's show_graph exactly (#987, #950): the
 * same rows and the same left-to-right order, with Keep inputs on the bottom
 * and outputs on top at its default. On Cohen & Huston's horse race, the loop
 * nodes once left show_graph's top row for rows of their own (#860), and the
 * order of each row came out reversed.
 */
import { readFileSync } from "fs";
import path from "path";
import { afterEach, expect, it, vi } from "vitest";
import type { Edge, Node } from "@xyflow/react";
import { Graphviz } from "@hpcc-js/wasm-graphviz";
import { computeShowGraphPlacement, placementFromGraphviz } from "./showGraphLayout";
import { applyLayout } from "./layout";
import { sizeOf } from "./ioRows";
import { DEFAULT_IO_ROWS } from "@/stores/ioRowsStore";

// show_graph's description of the horse race, as PsyNeuLink gives it.
const HORSE_RACE = readFileSync(path.join(__dirname, "__fixtures__", "showGraphRows", "horse_race.dot"), "utf8");

const INPUT = ["INPUT", "ORIGIN"];
const LOOP = ["CYCLE", "OUTPUT", "TERMINAL"];
const ROLES: Record<string, string[]> = {
  WORDS_INPUT: INPUT, COLORS_INPUT: INPUT, TASK_INPUT: INPUT,
  "WORDS HIDDEN": LOOP, "COLORS HIDDEN": LOOP, TASK: LOOP, RESPONSE: LOOP,
};
const ARROWS: [string, string][] = [
  ["WORDS_INPUT", "WORDS HIDDEN"], ["COLORS_INPUT", "COLORS HIDDEN"], ["TASK_INPUT", "TASK"],
  ["WORDS HIDDEN", "RESPONSE"], ["COLORS HIDDEN", "RESPONSE"], ["RESPONSE", "WORDS HIDDEN"], ["RESPONSE", "COLORS HIDDEN"],
  ["TASK", "WORDS HIDDEN"], ["TASK", "COLORS HIDDEN"], ["WORDS HIDDEN", "TASK"], ["COLORS HIDDEN", "TASK"],
];

type Centres = Map<string, { x: number; y: number; h: number }>;

/** Rows top to bottom (y grows downward), each left to right. */
function rows(at: Centres): string[][] {
  const out: { y: number; h: number; ids: string[] }[] = [];
  for (const [id, c] of [...at].sort((a, b) => a[1].y - b[1].y)) {
    const row = out.find((r) => Math.abs(r.y - c.y) < (r.h + c.h) / 4);
    if (row) row.ids.push(id);
    else out.push({ y: c.y, h: c.h, ids: [id] });
  }
  return out.map((r) => r.ids.sort((a, b) => at.get(a)!.x - at.get(b)!.x));
}

afterEach(() => vi.unstubAllGlobals());

it("keeps show_graph's rows and order on the horse race, io-rows at its default", async () => {
  expect(DEFAULT_IO_ROWS).toBe("layouts");
  const nodes: Node[] = Object.entries(ROLES).map(([id, roles]) => ({
    id, type: "mechanismNode", position: { x: 0, y: 0 }, data: { label: id, roles }, measured: { width: 160, height: 60 },
  }));
  const edges: Edge[] = ARROWS.map(([source, target], i) => ({ id: `e${i}`, source, target }));
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ dot: HORSE_RACE })));
  await computeShowGraphPlacement(
    { filePath: "/horse_race.py", compositionName: "FEEDFORWARD_STROOP_SYSTEM", options: { show_controller: true, show_learning: false, show_cim: false, show_nested: "nested" } },
    nodes,
  );

  // show_graph itself: its description laid out by Graphviz, untouched.
  const gv = await Graphviz.load();
  const theirs: Centres = new Map();
  for (const [id, b] of placementFromGraphviz(JSON.parse(gv.layout(HORSE_RACE, "json", "dot")), "").nodes) {
    if (id in ROLES) theirs.set(id, { x: b.x, y: b.y, h: b.h });
  }
  const ours: Centres = new Map(
    applyLayout("showgraph", nodes, edges, { ioRows: DEFAULT_IO_ROWS }).map((n) => {
      const { w, h } = sizeOf(n);
      return [n.id, { x: n.position.x + w / 2, y: n.position.y + h / 2, h }];
    }),
  );

  expect(rows(theirs)).toEqual([
    ["TASK", "COLORS HIDDEN", "RESPONSE", "WORDS HIDDEN"],
    ["TASK_INPUT", "COLORS_INPUT", "WORDS_INPUT"],
  ]);
  expect(rows(ours)).toEqual(rows(theirs));
});
