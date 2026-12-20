/**
 * The code editor's fold tab's place along its divider (#933), measured from
 * the page: the work area's height (the divider's length) and, when the
 * bottom panel is docked below and open, where its top edge is. Updated as
 * either changes size, so the tab follows a drag of the bottom panel's edge.
 * Undefined until measured: the tab is then centred along the whole line.
 */
import { useLayoutEffect, useState, type RefObject } from "react";
import { useCodeHandlePlaceStore } from "@/stores/codeHandlePlaceStore";
import { codeHandleCenter } from "@/utils/codeHandlePlace";

export function useCodeHandleCenter(
  work: RefObject<HTMLElement>,
  graph: RefObject<HTMLElement>,
  panelBelow: boolean,
  along = 40,
): number | undefined {
  const place = useCodeHandlePlaceStore((s) => s.place);
  const [size, setSize] = useState<{ total: number; edge: number | null } | null>(null);

  useLayoutEffect(() => {
    const w = work.current;
    if (!w) return;
    const measure = () => {
      const top = w.getBoundingClientRect().top;
      const g = graph.current;
      const edge = panelBelow && g ? Math.round(g.getBoundingClientRect().bottom - top) : null;
      const total = w.clientHeight;
      setSize((s) => (s && s.total === total && s.edge === edge ? s : { total, edge }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(w);
    if (graph.current) ro.observe(graph.current);
    return () => ro.disconnect();
  }, [work, graph, panelBelow]);

  if (!size || size.total <= 0) return undefined;
  return Math.round(codeHandleCenter({ place, total: size.total, edge: size.edge, along }));
}
