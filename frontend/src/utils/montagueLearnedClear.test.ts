/**
 * Nothing hidden in a custom layout (#389, #913): on Montague with learning
 * shown, the learned projection's diamond, which no layout saves, never lands
 * on a node, whichever sizes the boxes have.
 *
 * CI (show-graph-shapes.spec.ts, run 50700120793, and on devel) found the
 * Learning Mechanism on its diamond in Custom. The trace shows every node at
 * its saved place and the diamond at (180.7, 509.0), on the Learning
 * Mechanism: not between its ends, so the placement between them had not
 * moved it, and a diamond left where the layout engine put it stayed there.
 * The boxes below are the ones drawn in that run. Both ways are checked: a
 * diamond placed between its ends, and one whose ends it can't use, which now
 * still moves off any node (it used to be left as it was). Neither way falls
 * back onto a node when the search along the line finds no room.
 */
import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import type { Node } from "@xyflow/react";
import { useModelStore } from "@/stores/modelStore";
import { useGraphSettings } from "@/stores/graphSettingsStore";
import { referenceGraph } from "./__fixtures__/referenceGraphs";
import { drawnBox } from "./layout";
import { placeLearnedProjections } from "./learnedProjections";
import { boxesMeet, placeUnplacedClear } from "./clearSpot";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const shipped = JSON.parse(readFileSync(path.join(HERE, "../../../backend/reference_models/MontagueDayanSejnowski96.pnlview.json"), "utf8"));

function openCustom() {
  useGraphSettings.setState({ flat: true, pytorch: false, layoutStyle: "layered", direction: "BT", showLearning: true });
  useModelStore.setState({ nodes: [], edges: [], autoLayout: true });
  useModelStore.getState().markFreshOpen();
  useModelStore.getState().loadModelFromServer(referenceGraph("MontagueDayanSejnowski96"), shipped);
  const { nodes, edges, autoLayout } = useModelStore.getState();
  expect(autoLayout, "opens on its Library layout").toBe(false);
  return { nodes: nodes.map((n) => ({ ...n, position: { ...n.position } })), edges };
}

function overlaps(nodes: Node[], size: (n: Node) => { w: number; h: number }): string[] {
  const shown = nodes.filter((n) => !n.hidden && (n.type === "mechanismNode" || n.type === "learnedProjectionNode"));
  const out: string[] = [];
  for (let i = 0; i < shown.length; i++) {
    for (let j = i + 1; j < shown.length; j++) {
      const a = shown[i], b = shown[j];
      if (boxesMeet({ ...a.position, ...size(a) }, { ...b.position, ...size(b) }, -1)) out.push(`${a.id} on ${b.id}`);
    }
  }
  return out;
}

// The boxes as CI drew them (run 50700120793), in the graph's units.
const DRAWN: Record<string, { w: number; h: number }> = {
  SAMPLE: { w: 101, h: 44 },
  "TARGET for Action Selection": { w: 279, h: 46 },
  "Action Selection": { w: 167, h: 46 },
  PredictionError: { w: 147, h: 43 },
  "Learning Mechanism for MappingProjection from SAMPLE[RESULT] to Action Selection[InputPort-0]": { w: 857, h: 44 },
  "MappingProjection from SAMPLE[RESULT] to Action Selection[InputPort-0]": { w: 1046, h: 50 },
};
const drawn = (n: Node) => DRAWN[n.id] ?? drawnBox(n);
const AS_CI_DREW = { x: 180.669, y: 509.045 };

describe("Montague with learning shown, in Custom (#389, #913)", () => {
  for (const [source, size] of [["the estimated boxes", drawnBox], ["the boxes CI drew", drawn]] as const) {
    it(`the diamond between its ends is on no node: ${source}`, () => {
      const { nodes, edges } = openCustom();
      const diamond = nodes.find((n) => n.type === "learnedProjectionNode")!;
      expect(diamond, "a diamond is drawn").toBeTruthy();
      diamond.position = { ...AS_CI_DREW };
      placeLearnedProjections(nodes, edges, size);
      expect(overlaps(nodes, size)).toEqual([]);
    });

    it(`a diamond whose ends it can't use still moves off the node it is on: ${source}`, () => {
      const { nodes } = openCustom();
      const diamond = nodes.find((n) => n.type === "learnedProjectionNode")!;
      diamond.position = { ...AS_CI_DREW };
      expect(overlaps(nodes, size).length, "CI's picture: on the Learning Mechanism").toBeGreaterThan(0);
      placeLearnedProjections(nodes, [], size);
      expect(overlaps(nodes, size)).toEqual([]);
    });
  }

  it("a node the layout has no place for goes next to its neighbours, on no node", () => {
    const { nodes, edges } = openCustom();
    const lm = nodes.find((n) => n.id.startsWith("Learning Mechanism"))!;
    const sample = nodes.find((n) => n.id === "SAMPLE")!;
    lm.position = { ...sample.position }; // where an engine put it, among nodes since moved
    placeUnplacedClear(nodes, edges, new Set([lm.id]), drawn);
    placeLearnedProjections(nodes, edges, drawn);
    expect(overlaps(nodes, drawn)).toEqual([]);
  });
});
