/**
 * The code editor's fold tab's place along its divider (#933, #982), measured
 * from the page: the work area's height (the divider's length, the outer
 * split's box) and, when the tabs panel is docked below and open, where the
 * bar above it is (the top of `#pnv-pane-bottom`). Updated as either changes size, so the
 * tab follows a drag of the panel's edge. Undefined until measured: the tab
 * is then centred along the whole line.
 *
 * Called by the outer SplitPane (its `useTabCenterAt`), so only the split
 * re-renders when it changes, never the app around it: its panes are the
 * same elements, and React leaves them be.
 */
import { useLayoutEffect, useState, type RefObject } from "react";
import { useCodeHandlePlaceStore } from "@/stores/codeHandlePlaceStore";
import { useLayoutStore } from "@/stores/layoutStore";
import { codeHandleCenter } from "@/utils/codeHandlePlace";

/** The tab's length along a vertical line (PanelEdgeHandle's default). */
const TAB_ALONG = 40;

export function useCodeHandleCenter(container: RefObject<HTMLElement>): number | undefined {
  const place = useCodeHandlePlaceStore((s) => s.place);
  const panelBelow = useLayoutStore((s) => s.bottomVisible && s.graphVisible && s.bottomDock !== "right");
  const [size, setSize] = useState<{ total: number; edge: number | null } | null>(null);

  useLayoutEffect(() => {
    const w = container.current;
    if (!w) return;
    const below = document.getElementById("pnv-pane-bottom");
    const measure = () => {
      const top = w.getBoundingClientRect().top;
      const edge = panelBelow && below ? Math.round(below.getBoundingClientRect().top - top) : null;
      const total = w.clientHeight;
      setSize((s) => (s && s.total === total && s.edge === edge ? s : { total, edge }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(w);
    if (below) ro.observe(below);
    return () => ro.disconnect();
  }, [container, panelBelow]);

  if (!size || size.total <= 0) return undefined;
  return Math.round(codeHandleCenter({ place, total: size.total, edge: size.edge, along: TAB_ALONG }));
}
