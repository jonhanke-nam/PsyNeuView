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
import { computeShowGraphPlacement, placementFromGraphviz, sampleCourse } from "./showGraphLayout";
import { loopContact, pathPoints, placeSelfLoop, selfLoopGeometry } from "./selfLoop";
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

// On show_graph's one row, TASK's two lines to COLORS HIDDEN, its neighbour on
// the right, leave TASK's right side just where a loop there would open, so
// show_graph's own TASK loop runs along both of them. Every loop on the right,
// down to half the usual size, touches them; on the left none does. So the
// loop goes left (#771, nothing hidden #389), and the show_graph agreement
// check lists it in LOOPS_ELSEWHERE.
it("puts the horse race's TASK loop on the left, where it touches no line, as show_graph's right one would", async () => {
  const gv = await Graphviz.load();
  const sg = placementFromGraphviz(JSON.parse(gv.layout(HORSE_RACE, "json", "dot")), "");
  const S = 1.2; // Like show_graph enlarges show_graph's picture about this much (selfLoop.ts).
  const at = (q: { x: number; y: number }) => ({ x: q.x * S, y: q.y * S });
  const t = sg.nodes.get("TASK")!;
  const oval = { cx: t.x * S, cy: t.y * S, a: (t.w * S) / 2, b: (t.h * S) / 2 };
  const lines = sg.edges.filter((e) => e.tail !== e.head).map((e) => sampleCourse(e.spline, e.tip).map(at));
  const boxes = [...sg.nodes]
    .filter(([id]) => id !== "TASK")
    .map(([, n]) => ({ x: (n.x - n.w / 2) * S, y: (n.y - n.h / 2) * S, w: n.w * S, h: n.h * S }));

  const own = sg.edges.find((e) => e.tail === "TASK" && e.head === "TASK")!;
  expect(loopContact(sampleCourse(own.spline, own.tip).map(at), lines, boxes).onLines).toBeGreaterThan(20);
  for (const size of [1, 0.8, 0.5]) {
    expect(loopContact(pathPoints(selfLoopGeometry(oval, 0, undefined, size).path, 3), lines, boxes).onLines).toBeGreaterThan(0);
  }
  const placed = placeSelfLoop(oval, lines, undefined, boxes);
  expect(placed.side).toBeCloseTo(Math.PI);
  expect(placed.size).toBe(1);
  expect(loopContact(pathPoints(placed.path, 3), lines, boxes)).toEqual({ onLines: 0, inNodes: 0 });
});
