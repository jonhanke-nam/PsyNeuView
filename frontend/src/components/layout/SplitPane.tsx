/**
 * Two panes and the handle between them (#418). Replaces the Allotment
 * splitters, whose sash could be neither focused nor given a collapse tab.
 *
 * Sizes work as Allotment's did, so a stored layout keeps its shape: the
 * stored pair is a proportion (pixels from a drag, or the defaults' 25/75),
 * first pane takes that share (rounded to a pixel), and a window resize scales both. Each
 * pane has a minimum. A hidden pane stays mounted at zero size (its state is
 * kept); the other fills the split.
 *
 * One pane is the collapsible one, and the handle on its edge (PanelEdgeHandle)
 * collapses and restores it. The handle stays on the edge while that pane is
 * collapsed, so it always comes back from where it went. Its tab sits on the
 * divider, half on each side (#980): see splitTabPlacement.
 */

import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { PanelEdgeHandle, type Direction } from "@/components/common/PanelEdgeHandle";
import { noteLayoutAction } from "@/utils/viewUndo";

export interface SplitPaneProps {
  /** "row": side by side, a vertical line between. "column": stacked, a horizontal line. */
  direction: "row" | "column";
  /** The stored proportion [first, second]. */
  sizes: number[];
  /** A drag or a key press ended: the pixel sizes [first, second], to persist. */
  onSizesChange: (sizes: number[]) => void;
  first: ReactNode;
  second: ReactNode;
  firstVisible: boolean;
  secondVisible: boolean;
  firstMin: number;
  secondMin: number;
  /** Which pane the handle collapses. */
  collapsible: "first" | "second";
  /** The collapsible pane's element id (aria-controls). */
  paneId: string;
  /** Show or hide the collapsible pane. */
  onToggle: () => void;
  /** e.g. "the code editor": the tab says "Collapse the code editor" / "Show the code editor". */
  paneName: string;
  /**
   * Where the tab sits (PanelEdgeHandle): its side of the line, offset, and
   * size. By default it is centred on the divider, half over each pane
   * (#980); on the window's edge (the other pane hidden) it hangs inward.
   */
  tabSide?: "center" | "before" | "after";
  tabOffset?: number;
  /**
   * A hook giving the tab's centre along the line, in px from its start, or
   * undefined for the middle (#933): the code editor's ‹ level with the bar
   * above the bottom panel (#982; hooks/useCodeHandleCenter.ts). Given the split's box.
   * Called here so only the split re-renders when it changes. Pass the same
   * function every time.
   */
  useTabCenterAt?: (container: RefObject<HTMLDivElement>) => number | undefined;
  tabAlong?: number;
  tabCross?: number;
  /**
   * The collapsible pane is collapsed: leave a gutter this many px deep at
   * its edge of the window to hold the tab, so it never lies over the other
   * pane (the graph canvas, #418; the Components panel beside it, #933).
   */
  collapsedGutter?: number;
  /**
   * Extra px the second pane takes from the first while both show, on top
   * of its share: room for a strip docked inside it (the trace bar, #533),
   * so the pane's own content keeps the size it had.
   */
  secondExtra?: number;
  testId?: string;
  handleTestId?: string;
  tabTestId?: string;
}

/**
 * How deep this split is nested inside other splits. An outer split's handle
 * is drawn above the handles of splits inside its panes, so where the code
 * editor's ‹ sits on the bar above the bottom panel (#982), the ‹ is on top
 * and takes the click, not the bar.
 */
const SplitDepth = createContext(0);

/** The gutter's z-index: 35 (#1391) for a nested split, one more for the outermost. */
export function splitGutterZ(depth: number): number {
  return depth === 0 ? 36 : 35;
}

export function SplitPane({
  direction,
  sizes,
  onSizesChange,
  first,
  second,
  firstVisible,
  secondVisible,
  firstMin,
  secondMin,
  collapsible,
  paneId,
  onToggle,
  paneName,
  tabSide,
  tabOffset,
  useTabCenterAt = noTabCenter,
  tabAlong,
  tabCross,
  collapsedGutter,
  secondExtra = 0,
  testId,
  handleTestId,
  tabTestId,
}: SplitPaneProps) {
  const row = direction === "row";
  const depth = useContext(SplitDepth);
  const containerRef = useRef<HTMLDivElement>(null);
  const tabCenterAt = useTabCenterAt(containerRef);
  const firstRef = useRef<HTMLDivElement>(null);
  // The proportion on screen: the stored one until a drag changes it.
  const [live, setLive] = useState<number[]>(() => normalise(sizes));
  useLayoutEffect(() => setLive(normalise(sizes)), [sizes]);
  // The total and the first pane's size when a drag began.
  const dragStart = useRef<{ total: number; first: number } | null>(null);
  // Re-render on container resize, so the separator's aria-value stays true.
  // Re-render on container resize, so the separator's aria-value stays true.
  // (The panes' sizes themselves are pure CSS, so they never lag a resize.)
  const [, setTick] = useState(0);
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setTick((t) => t + 1));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The first pane's size as the stored proportion counts it: what is on
  // screen, plus the room it gives the second pane's docked strip (#533), so
  // a drag or a key press during a trace stores the same split as without.
  const extraNow = firstVisible && secondVisible ? Math.round(secondExtra) : 0;
  const measure = useCallback(() => {
    const c = containerRef.current?.getBoundingClientRect();
    const f = firstRef.current?.getBoundingClientRect();
    const total = c ? (row ? c.width : c.height) : 0;
    const firstPx = f ? (row ? f.width : f.height) + extraNow : 0;
    return { total, first: firstPx };
  }, [row, extraNow]);

  const clampFirst = (px: number, total: number) =>
    Math.max(firstMin, Math.min(total - secondMin, px));

  const both = firstVisible && secondVisible;
  const expanded = collapsible === "first" ? firstVisible : secondVisible;

  const { total, first: firstNow } = measure();
  const collapsibleNow = collapsible === "first" ? firstNow : total - firstNow;
  const pct = (px: number) => (total > 0 ? (100 * px) / total : 0);
  const collapsibleMin = collapsible === "first" ? firstMin : secondMin;
  const otherMin = collapsible === "first" ? secondMin : firstMin;

  const commit = (firstPx: number, totalPx: number) => {
    const next = [Math.round(firstPx), Math.round(totalPx - firstPx)];
    setLive(next);
    onSizesChange(next);
  };

  const resize = {
    disabled: !both,
    valueNow: pct(collapsibleNow),
    valueMin: pct(collapsibleMin),
    valueMax: Math.max(pct(collapsibleMin), 100 - pct(otherMin)),
    onDragStart: () => {
      dragStart.current = measure();
      // The canvas re-fits as the split moves; Undo can take that back (#533).
      noteLayoutAction();
    },
    onDragMove: (delta: number) => {
      noteLayoutAction();
      const s = dragStart.current;
      if (!s) return;
      const f = clampFirst(s.first + delta, s.total);
      setLive([f, s.total - f]);
    },
    onDragEnd: () => {
      const s = dragStart.current;
      dragStart.current = null;
      if (!s) return;
      const m = measure();
      commit(m.first, m.total);
    },
    onStep: (delta: number) => {
      noteLayoutAction();
      const m = measure();
      commit(clampFirst(m.first + delta, m.total), m.total);
    },
  };

  const { gutter, at, side, handleStyle } = splitTabPlacement({
    row,
    collapsible,
    firstVisible,
    secondVisible,
    collapsedGutter,
    tabSide,
  });

  const foldToward: Direction =
    collapsible === "first" ? (row ? "left" : "up") : row ? "right" : "down";

  // A hidden pane stays laid out at zero size and invisible, as Allotment
  // kept it, so what is inside it keeps its state and measures itself. With
  // both hidden (a blank screen, #215), the first keeps the space, still
  // invisible: the graph inside it must have a size to start a walkthrough
  // opened by its link.
  // Both showing: the first pane gets its share rounded to a whole pixel,
  // as Allotment laid them out, and the second the rest, so a stored split
  // lands on the same pixel it did before (#418). In CSS, not from a measured
  // length, so a window resize moves the panes in the same frame: a frame
  // late, a scroll inside a pane that started then would land elsewhere.
  const share = `round(${((100 * live[0]) / (live[0] + live[1])).toFixed(4)}%, 1px)`;
  const firstShare = secondExtra > 0 ? `calc(${share} - ${Math.round(secondExtra)}px)` : share;
  const paneStyle = (min: number, visible: boolean, isFirst: boolean): React.CSSProperties => {
    const keepsSpace = visible || (isFirst && !firstVisible && !secondVisible);
    const flex = !keepsSpace ? "0 0 0px" : both ? (isFirst ? `0 0 ${firstShare}` : "1 1 0px") : "1 1 0px";
    return {
      flex,
      // The second pane keeps its minimum: the first stops short of it.
      ...(both && isFirst ? { [row ? "maxWidth" : "maxHeight"]: `calc(100% - ${secondMin}px)` } : {}),
      visibility: visible ? undefined : "hidden",
      [row ? "minWidth" : "minHeight"]: visible && both ? min : 0,
      [row ? "minHeight" : "minWidth"]: 0,
      position: "relative",
      overflow: "hidden",
    };
  };

  const label = paneName;
  return (
    <div
      ref={containerRef}
      data-testid={testId}
      style={{
        display: "flex",
        flexDirection: row ? "row" : "column",
        width: "100%",
        height: "100%",
        position: "relative",
        overflow: "hidden",
      }}
    >
      <div ref={firstRef} id={collapsible === "first" ? paneId : undefined} style={paneStyle(firstMin, firstVisible, true)}>
        <SplitDepth.Provider value={depth + 1}>{first}</SplitDepth.Provider>
      </div>
      {/* A zero-size slot on the edge: the handle sits across it and takes no
          space; or, for a collapsed second pane, the gutter that holds its tab. */}
      <div
        className={gutter ? "pnv-split-gutter" : undefined}
        data-testid={gutter && testId ? `${testId}-gutter` : undefined}
        style={{ flex: `0 0 ${gutter}px`, position: "relative", zIndex: splitGutterZ(depth) }}
      >
        <PanelEdgeHandle
          orientation={row ? "vertical" : "horizontal"}
          foldToward={foldToward}
          expanded={expanded}
          onToggle={onToggle}
          controls={paneId}
          collapseLabel={`Collapse ${label}`}
          expandLabel={`Show ${label}`}
          resizeLabel={`Resize ${label}`}
          resize={resize}
          testId={handleTestId}
          tabTestId={tabTestId}
          tabSide={side}
          tabOffset={tabOffset}
          tabCenterAt={tabCenterAt}
          tabAlong={tabAlong}
          tabCross={tabCross}
          at={at}
          style={handleStyle}
        />
      </div>
      <div id={collapsible === "second" ? paneId : undefined} style={paneStyle(secondMin, secondVisible, false)}>
        <SplitDepth.Provider value={depth + 1}>{second}</SplitDepth.Provider>
      </div>
    </div>
  );
}

export interface SplitTabPlacementInput {
  row: boolean;
  collapsible: "first" | "second";
  firstVisible: boolean;
  secondVisible: boolean;
  collapsedGutter?: number;
  tabSide?: "center" | "before" | "after";
}

export interface SplitTabPlacement {
  /** The gutter's depth in px: non-zero only while the collapsible pane is collapsed. */
  gutter: number;
  /** The window edge the handle is on, when the other pane is hidden. */
  at: "start" | "end" | undefined;
  /** The tab's side of the line (PanelEdgeHandle tabSide). */
  side: "center" | "before" | "after";
  /** Where the handle sits in its slot (the gutter, when there is one). */
  handleStyle: CSSProperties | undefined;
}

/**
 * Where a split's handle and tab sit (#980, replacing #530's hanging tab).
 *
 *  - Both panes open: the tab is centred on the divider, half over each pane,
 *    so it reads as part of the bar between them.
 *  - The collapsible pane collapsed, with a gutter: the gutter is the divider
 *    left where the pane folded. The line runs down its middle and the tab is
 *    centred on it, wholly inside the gutter, so it never lies over the pane
 *    beside it (the Components panel, #933; the canvas, #418).
 *  - The other pane hidden: the handle is on the window's edge, with nothing
 *    to straddle, so the tab hangs inward and stays on screen.
 *
 * A `tabSide` given by the caller wins where there are two panes.
 */
export function splitTabPlacement({
  row,
  collapsible,
  firstVisible,
  secondVisible,
  collapsedGutter,
  tabSide,
}: SplitTabPlacementInput): SplitTabPlacement {
  const collapsedNow = collapsible === "second" ? !secondVisible && firstVisible : !firstVisible && secondVisible;
  const gutter = collapsedGutter && collapsedNow ? collapsedGutter : 0;
  if (gutter) {
    return { gutter, at: undefined, side: "center", handleStyle: row ? { left: "50%" } : { top: "50%" } };
  }
  const at = edgeAt(firstVisible, secondVisible);
  if (at) return { gutter: 0, at, side: at === "start" ? "after" : "before", handleStyle: undefined };
  return { gutter: 0, at: undefined, side: tabSide ?? "center", handleStyle: undefined };
}

/** A proportion with two positive parts. */
function normalise(sizes: number[]): number[] {
  const a = sizes[0] > 0 ? sizes[0] : 1;
  const b = sizes[1] > 0 ? sizes[1] : 1;
  return [a, b];
}

/**
 * Where the handle's slot is when a pane is hidden: at the split's start or
 * end edge. There the band moves inside the window and the tab sits wholly
 * on screen (index.css, `.pnv-handle[data-at]`).
 */
function edgeAt(firstVisible: boolean, secondVisible: boolean): "start" | "end" | undefined {
  if (!firstVisible) return "start";
  if (!secondVisible) return "end";
  return undefined;
}

/** No tab centre of its own: the tab sits where `tabAt` says. */
function noTabCenter(): number | undefined {
  return undefined;
}
