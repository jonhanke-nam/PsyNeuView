/**
 * The canvas's side of making room for expanded nodes (#866; the room itself
 * is utils/expandRoom.ts).
 *
 * - Tells the layout which nodes are expanded and what size each is folded,
 *   so the layouts, the overlap nudge and frame fits all keep working on the
 *   folded graph, and an expansion never changes a layout or a saved file.
 * - Works out the room from the boxes as drawn, again whenever a size
 *   changes (an expansion, a port renamed in one, a font arriving). Only
 *   positions follow from it, never sizes, so it can't feed itself.
 * - Holds the room still while a node is dragged, so nothing jumps under the
 *   pointer.
 * - Keeps the view steady: it moves only if a newly expanded node would not
 *   be seen whole, and then only as far as that needs.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useReactFlow, useStore, useStoreApi, type Node } from "@xyflow/react";
import { useGraphSettings } from "@/stores/graphSettingsStore";
import { NODE_HEIGHT, NODE_WIDTH } from "@/stores/modelStore";
import {
  foldedSize,
  noteExpandedIds,
  noteFoldedSize,
  roomForExpanded,
  type Room,
  type Size,
} from "@/utils/expandRoom";

const NO_ROOM: Room = { offsets: new Map(), frames: new Map() };
/** Room kept round a newly expanded node brought into view (px on screen). */
const REVEAL_MARGIN = 24;

/** The drawn sizes of the canvas's nodes (not open frames: the room sizes those), as one string. */
function drawnSizes(s: { nodeLookup: Map<string, { type?: string; measured?: { width?: number; height?: number } }> }): string {
  let out = "";
  s.nodeLookup.forEach((n, id) => {
    if (n.type === "compositionNode") return;
    out += `${id}:${Math.round(n.measured?.width ?? 0)}x${Math.round(n.measured?.height ?? 0)};`;
  });
  return out;
}

/**
 * `nodes`: the canvas's nodes at the positions they are drawn from (the
 * layout's, after the type-tag stretch of #288).
 */
export function useExpandRoom(nodes: Node[]): { room: Room; setDragging: (on: boolean) => void } {
  const expandedLabels = useGraphSettings((s) => s.expandedNodes);
  const rf = useStoreApi();
  const { fitBounds } = useReactFlow();
  const sizes = useStore(drawnSizes);
  const [dragging, setDragging] = useState(false);

  const expandedIds = useMemo(
    () =>
      expandedLabels.size === 0
        ? []
        : nodes
            .filter(
              (n) =>
                n.type === "mechanismNode" &&
                expandedLabels.has(String((n.data as { label?: string } | undefined)?.label ?? "")),
            )
            .map((n) => n.id),
    [nodes, expandedLabels],
  );
  const expandedKey = expandedIds.join("␟");

  // The layout's view of things: which are expanded, and their folded sizes,
  // read from the page (a node just folded is drawn folded by now).
  useLayoutEffect(() => {
    noteExpandedIds(expandedIds);
    const expanded = new Set(expandedIds);
    for (const n of nodes) {
      if (n.type !== "mechanismNode" || expanded.has(n.id)) continue;
      const el = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(n.id)}"]`);
      if (el && el.offsetWidth > 0) noteFoldedSize(n.id, { w: el.offsetWidth, h: el.offsetHeight });
    }
  }, [expandedKey, sizes]); // eslint-disable-line react-hooks/exhaustive-deps

  const last = useRef<Room>(NO_ROOM);
  const room = useMemo(() => {
    if (dragging) return last.current;
    if (expandedIds.length === 0) return NO_ROOM;
    const { nodeLookup } = rf.getState();
    const drawn = (id: string): Size | null => {
      const m = nodeLookup.get(id)?.measured;
      return m?.width && m?.height ? { w: m.width, h: m.height } : null;
    };
    const expanded = new Map<string, Size>();
    for (const id of expandedIds) {
      const s = drawn(id);
      if (s) expanded.set(id, s);
    }
    const sizeOf = (n: Node): Size => {
      if (n.type === "compositionNode" && n.style?.width && n.style?.height) {
        return { w: Number(n.style.width), h: Number(n.style.height) };
      }
      // An expanded node not yet seen folded is taken at its drawn size:
      // no room is made for it rather than the wrong room.
      return (expanded.has(n.id) ? foldedSize(n.id) : null) ?? drawn(n.id) ?? { w: NODE_WIDTH, h: NODE_HEIGHT };
    };
    return roomForExpanded({ nodes, expanded, sizeOf });
  }, [nodes, expandedKey, sizes, dragging]); // eslint-disable-line react-hooks/exhaustive-deps
  last.current = room;

  // Bring a newly expanded node into view, whole, if it isn't: the view
  // widens about what was already seen, and doesn't move otherwise.
  const seen = useRef<Set<string>>(new Set());
  useEffect(() => {
    const now = new Set(expandedIds);
    for (const id of [...seen.current]) if (!now.has(id)) seen.current.delete(id);
    const fresh = expandedIds.filter((id) => !seen.current.has(id));
    if (fresh.length === 0) return;
    const { nodeLookup, width, height, transform } = rf.getState();
    const [tx, ty, zoom] = transform;
    if (!width || !height || !zoom) return;
    const view = { x0: -tx / zoom, y0: -ty / zoom, x1: (width - tx) / zoom, y1: (height - ty) / zoom };
    let want = { ...view };
    let outside = false;
    for (const id of fresh) {
      const n = nodeLookup.get(id);
      const folded = foldedSize(id);
      const w = n?.measured?.width, h = n?.measured?.height;
      // Wait until it is drawn expanded (and with its room).
      if (!n || !w || !h || (folded && w <= folded.w + 0.5 && h <= folded.h + 0.5)) continue;
      seen.current.add(id);
      const p = n.internals.positionAbsolute;
      const m = REVEAL_MARGIN / zoom;
      const b = { x0: p.x - m, y0: p.y - m, x1: p.x + w + m, y1: p.y + h + m };
      if (b.x0 >= view.x0 && b.y0 >= view.y0 && b.x1 <= view.x1 && b.y1 <= view.y1) continue;
      outside = true;
      want = {
        x0: Math.min(want.x0, b.x0),
        y0: Math.min(want.y0, b.y0),
        x1: Math.max(want.x1, b.x1),
        y1: Math.max(want.y1, b.y1),
      };
    }
    if (outside) void fitBounds({ x: want.x0, y: want.y0, width: want.x1 - want.x0, height: want.y1 - want.y0 }, { padding: 0 });
  }, [room, expandedKey, sizes]); // eslint-disable-line react-hooks/exhaustive-deps

  return { room, setDragging };
}
