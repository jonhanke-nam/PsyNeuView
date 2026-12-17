/**
 * A small clock by each node whose schedule has a condition on it (#770).
 * Lighter where PsyNeuLink set the condition itself, which its words then say.
 * Hover or focus reads the condition in words; a click selects the node and
 * opens its Scheduling section. Settings ▸ Appearance ▸ Scheduling hides them.
 * In its place: a red "no entry" where the node is why the model can never
 * finish, a yellow triangle where it can never run (#799). Those always show.
 *
 * Placed, like the line names (LineNamePlacer), once the picture has settled,
 * and after them, so a mark covers nothing and nothing covers it
 * (utils/scheduleMarkPlacement.ts). A dragged node carries its mark with it.
 * Zoomed out, the red and yellow ones keep a readable size, so they are placed
 * again when a zoom has ended; during it, and in a pan, nothing is worked out.
 */
import { useEffect, useMemo, useState } from "react";
import { useStore, useStoreApi, ViewportPortal } from "@xyflow/react";
import { useConditionCatalog } from "@/stores/conditionCatalogStore";
import { useLineNames } from "@/stores/lineNamesStore";
import { useModelStore } from "@/stores/modelStore";
import { useScheduleFocus } from "@/stores/scheduleFocusStore";
import { useScheduleMarksStore } from "@/stores/scheduleMarksStore";
import type { Box } from "@/utils/lineNamePlacement";
import { graphNodeFor, partsText, sentence } from "@/utils/schedule";
import { neverFinishes, neverRuns } from "@/utils/scheduleChecks";
import { explainNever, noLimitTrouble, scheduleTrouble } from "@/utils/scheduleWhy";
import { ScheduleSign, type SignKind } from "@/components/common/ScheduleSign";
import { LEAST_PX, MARK_SIZE, placeScheduleMarks, type Drawn, type NodeToMark, type Place } from "@/utils/scheduleMarkPlacement";
import { linePoints } from "./LineNamePlacer";
import { NODE_LAYER_Z } from "./canvasLayers";

/** A little longer than the line names take to settle, as the marks keep clear of them. */
const SETTLE_MS = 120;
/** The User Timing measure each placement records, for the e2e checks. */
export const MARKS_MEASURE = "pnv-place-schedule-marks";
/** A frame's name and buttons: its top strip. */
const FRAME_HEADER = 38;
/** What is drawn by a node or a line and isn't its outline or its course. */
const SMALL_THINGS = [
  '[data-testid="line-name"]', '[data-testid="gsc-edge-badge"]', '[data-testid="edge-arrowhead"]', '[data-testid="edge-port-dot"]',
  '[data-testid^="run-badge-"]', '[data-testid^="value-pill-"]', '[data-testid="node-order-badge"]',
  ".react-flow__handle:not([data-testid='node-drop-target'])",
].join(", ");

/** `own`: PsyNeuLink set every one of its conditions, not the model's code. */
interface Mark { nodeId: string; name: string; words: string; own: boolean; kind: SignKind }

/** Every node on the graph with a condition, and what its conditions say. */
function useMarks(): Mark[] {
  const schedules = useModelStore((s) => s.schedules);
  const nodes = useModelStore((s) => s.nodes);
  const catalog = useConditionCatalog();
  return useMemo(() => {
    const out: Mark[] = [];
    for (const schedule of schedules) {
      const wrong = new Set([...neverRuns(schedule), ...(neverFinishes(schedules, schedule)?.nodes ?? [])]);
      const said = new Map<string, { varName: string | null; words: string[]; own: boolean }>();
      // Which kind it is, as the Inspector's two headings say it.
      for (const [start, placed] of [["", schedule.conditions], ["Order: ", schedule.ordering]] as const) {
        for (const c of placed) {
          const own = said.get(c.owner) ?? { varName: c.ownerVar, words: [], own: true };
          own.words.push(`${start}${c.owner} runs ${partsText(sentence(c.condition, catalog, { owner: c.owner }))}${c.source === "psyneulink" ? ", set by PsyNeuLink" : ""}`);
          own.own &&= c.source === "psyneulink";
          said.set(c.owner, own);
        }
      }
      for (const [name, { varName, words, own }] of said) {
        const node = graphNodeFor(nodes, name, varName);
        if (!node || out.some((m) => m.nodeId === node.id)) continue;
        // What a trial waits for with nothing to end it: at the node that waits.
        const trouble = wrong.has(name) ? scheduleTrouble(schedules, schedule, catalog, name) : noLimitTrouble(schedules, schedule, catalog, name);
        out.push({ nodeId: node.id, name, own, kind: trouble?.level ?? "condition", words: [...(trouble ? [trouble.words.replace(/\.$/, "")] : []), ...words].join(". ") });
      }
    }
    // Inside a composition that is folded, the folded node has the sign.
    for (const schedule of schedules) {
      for (const n of schedule.nodes) {
        const inner = schedules.find((s) => s.name === n.name && s.path.join("\n") === [...schedule.path, schedule.name].join("\n"));
        const why = inner && neverFinishes(schedules, inner);
        const node = why && graphNodeFor(nodes, n.name, n.varName);
        if (!node || why.nodes.some((x) => out.some((m) => m.name === x && m.kind === "error"))) continue;
        const words = explainNever(schedules, inner, why, catalog).words.replace(/\.$/, "");
        const there = out.find((m) => m.nodeId === node.id);
        if (there) Object.assign(there, { kind: "error", words: `${words}. ${there.words}` });
        else out.push({ nodeId: node.id, name: n.name, own: false, kind: "error", words });
      }
    }
    return out;
  }, [schedules, nodes, catalog]);
}

export function ScheduleMarks() {
  const shown = useScheduleMarksStore((s) => s.marks === "shown");
  const all = useMarks();
  const marks = useMemo(() => (shown ? all : all.filter((m) => m.kind !== "condition")), [shown, all]);
  return marks.length > 0 ? <Placed marks={marks} /> : null;
}

function Placed({ marks }: { marks: Mark[] }) {
  const rf = useStoreApi();
  const nodes = useStore((s) => s.nodes); // moves with a dragged node
  const ids = marks.map((m) => `${m.kind === "condition" ? "" : "!"}${m.nodeId}`).join("\n");
  const [places, setPlaces] = useState<Record<string, Place>>({});
  const [changes, setChanges] = useState(0);
  const names = useLineNames((s) => s.places);

  // Lines, names, badges and ports drawn or moved without a node moving.
  useEffect(() => {
    const pane = rf.getState().domNode;
    if (!pane) return;
    const seen = new MutationObserver(() => setChanges((n) => n + 1));
    for (const part of pane.querySelectorAll(".react-flow__edges, .react-flow__nodes, .react-flow__edgelabel-renderer")) {
      seen.observe(part, { subtree: true, childList: true, attributes: true, attributeFilter: ["d", "transform", "visibility"] });
    }
    return () => seen.disconnect();
  }, [rf]);

  // Zoomed out so far that a red or yellow sign would be too small to read.
  useEffect(() => {
    if (!ids.includes("!")) return;
    const size = (zoom: number) => Math.max(MARK_SIZE, LEAST_PX / zoom);
    let was = size(rf.getState().transform[2]);
    let timer: ReturnType<typeof setTimeout>;
    const stop = rf.subscribe((s) => {
      const now = size(s.transform[2]);
      if (now === was) return;
      was = now;
      clearTimeout(timer);
      timer = setTimeout(() => setChanges((n) => n + 1), SETTLE_MS);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [rf, ids]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const next = read(rf.getState(), new Map(ids.split("\n").map((id) => [id.replace(/^!/, ""), id.startsWith("!")])));
      if (next) setPlaces((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [rf, ids, nodes, names, changes]);

  const lookup = rf.getState().nodeLookup;
  return (
    <ViewportPortal>
      {marks.map((m) => {
        const node = lookup.get(m.nodeId);
        const at = places[m.nodeId];
        if (!node || node.hidden || !at) return null;
        const pos = node.internals.positionAbsolute;
        return <Clock key={m.nodeId} mark={m} x={pos.x + at.x} y={pos.y + at.y} size={at.size} />;
      })}
    </ViewportPortal>
  );
}

function Clock({ mark, x, y, size }: { mark: Mark; x: number; y: number; size: number }) {
  return (
    <button
      type="button"
      className="nodrag nopan"
      data-testid="schedule-mark"
      data-node-id={mark.nodeId}
      data-kind={mark.kind}
      data-set-by={mark.own && mark.kind === "condition" ? "psyneulink" : "code"}
      aria-label={`${mark.words}. Open its schedule.`}
      data-tip={mark.words}
      onClick={(e) => {
        e.stopPropagation();
        useModelStore.getState().setSelectedNodeId(mark.nodeId);
        useScheduleFocus.getState().show(mark.name);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      // A right-click is for the node it belongs to: its menu has Remove condition.
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        document.querySelector(`.react-flow__node[data-id="${CSS.escape(mark.nodeId)}"]`)
          ?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: e.clientX, clientY: e.clientY }));
      }}
      style={{
        position: "absolute", left: x - size / 2, top: y - size / 2, width: size, height: size,
        padding: 0, border: "none", borderRadius: "50%", background: "var(--pnv-surface)", color: mark.own && mark.kind === "condition" ? "var(--pnv-mark-light)" : "var(--pnv-text-secondary)",
        cursor: "pointer", pointerEvents: "all", zIndex: NODE_LAYER_Z + 2, display: "block",
      }}
    >
      <ScheduleSign kind={mark.kind} size={size} />
    </button>
  );
}

/** The picture as it is drawn now, and each mark's place in it. Null while the pointer drags a node. `marked`: which nodes, and whether red or yellow. */
function read(state: ReturnType<ReturnType<typeof useStoreApi>["getState"]>, marked: Map<string, boolean>): Record<string, Place> | null {
  const pane = state.domNode;
  if (!pane || state.nodes.some((n) => n.dragging)) return null;
  const start = performance.now();
  const toMark: NodeToMark[] = [];
  const drawn: Drawn = { solids: [], lines: [] };
  const shapes = new Map<string, string>();
  pane.querySelectorAll<HTMLElement>("[data-node-shape]").forEach((el) => {
    shapes.set(el.closest<HTMLElement>(".react-flow__node")?.dataset.id ?? "", el.dataset.nodeShape ?? "");
  });
  state.nodeLookup.forEach((n) => {
    const w = n.measured?.width, h = n.measured?.height;
    if (n.hidden || !w || !h) return;
    const { x, y } = n.internals.positionAbsolute;
    const box: Box = { x0: x, y0: y, x1: x + w, y1: y + h };
    const frame = n.type === "compositionNode";
    const oval = /circle|oval/.test(shapes.get(n.id) ?? "");
    if (marked.has(n.id)) toMark.push({ id: n.id, box, square: !oval, urgent: marked.get(n.id) });
    if (frame) {
      // Its inside belongs to what is in it: only its border and header are drawn.
      const corners = [{ x, y }, { x: box.x1, y }, { x: box.x1, y: box.y1 }, { x, y: box.y1 }, { x, y }];
      drawn.lines.push({ pts: corners, half: 1 });
      drawn.solids.push({ box: { ...box, y1: y + FRAME_HEADER }, oval: false });
    } else drawn.solids.push({ box, oval });
  });
  pane.querySelectorAll<SVGPathElement>("path.react-flow__edge-path").forEach((path) => {
    const cs = getComputedStyle(path);
    if (cs.display === "none" || cs.visibility === "hidden") return;
    drawn.lines.push({ pts: linePoints(path.getAttribute("d") ?? ""), half: parseFloat(cs.strokeWidth) / 2 || 1 });
  });
  const origin = pane.getBoundingClientRect();
  const [tx, ty, zoom] = state.transform;
  pane.querySelectorAll<HTMLElement>(SMALL_THINGS).forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 0.5 || r.height < 0.5 || getComputedStyle(el).visibility === "hidden") return;
    const x0 = (r.left - origin.left - tx) / zoom, y0 = (r.top - origin.top - ty) / zoom;
    drawn.solids.push({ box: { x0, y0, x1: x0 + r.width / zoom, y1: y0 + r.height / zoom }, oval: false });
  });
  const places = placeScheduleMarks(toMark, drawn, zoom);
  // Whole tenths, so a place read again at another zoom is the same place.
  for (const p of Object.values(places)) { p.x = Math.round(p.x * 10) / 10; p.y = Math.round(p.y * 10) / 10; p.size = Math.round(p.size * 10) / 10; }
  try {
    performance.measure(MARKS_MEASURE, { start, duration: performance.now() - start });
  } catch {
    // No User Timing here.
  }
  return places;
}
