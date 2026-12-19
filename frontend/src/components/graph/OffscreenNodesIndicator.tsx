/**
 * The canvas's Fit button, which says when part of the graph is off screen
 * (#1183, #609 decision 8).
 *
 * The canvas re-fits when its space changes (#533), unless the user has
 * panned or zoomed: someone who has zoomed in on a node to read its ports
 * should not lose that because a run finished (the reason #1183 gave). Their
 * view is kept, and nudged only to bring back what they could already see.
 * So parts they had not been looking at can still be out of sight.
 *
 * That used to be a notice of its own at the canvas's top right, "⌖ 2 nodes
 * off-screen Fit". Now it is a small dot on the Fit button itself, whose
 * tooltip says how many nodes are off screen; Fit brings them all back. One
 * control, one place (#609). The dot keeps the notice's test id,
 * `offscreen-nodes-indicator`, with the count in `data-count`.
 *
 * Rendered inside React Flow's <Controls>, so it reads the store directly.
 */

import { ControlButton, useStore } from "@xyflow/react";
import { offscreenNodeIds, type NodeBox } from "@/utils/offscreenNodes";

/** How many nodes are wholly or partly outside the view. */
export function useOffscreenNodeCount(): number {
  // A count, not a list — a primitive keeps this from re-rendering on every
  // frame of a pan, where the set of ids churns but the number rarely does.
  return useStore((state) => {
    const boxes: NodeBox[] = [];
    for (const node of state.nodeLookup.values()) {
      if (node.hidden) continue;
      const position = node.internals.positionAbsolute;
      boxes.push({
        id: node.id,
        x: position.x,
        y: position.y,
        width: node.measured?.width ?? 0,
        height: node.measured?.height ?? 0,
      });
    }
    return offscreenNodeIds(boxes, {
      transform: state.transform,
      width: state.width,
      height: state.height,
    }).length;
  });
}

/** The Fit button's tooltip: what it does, its keys, and what is off screen. */
export function fitButtonTip(offscreen: number, keys: string): string {
  const fit = `Fit the graph to the window${keys ? ` (${keys})` : ""}`;
  if (offscreen <= 0) return fit;
  const lead = offscreen === 1 ? "1 node is off screen" : `${offscreen} nodes are off screen`;
  return `${lead}. Fit to see them all${keys ? ` (${keys})` : ""}`;
}

export interface FitControlProps {
  onClick: () => void;
  /** The keys that fit, as this platform writes them (⌘9 or ⇧1). */
  keys: string;
  /** The word "Fit" rather than the icon (Settings ▸ Appearance ▸ Canvas controls). */
  word: boolean;
  /** Whether the graph has settled: no dot while it is still being placed. */
  ready: boolean;
}

/** Fit, under + and −, with the off-screen dot (#289, #609). */
export function FitControl({ onClick, keys, word, ready }: FitControlProps) {
  const count = useOffscreenNodeCount();
  const offscreen = ready ? count : 0;
  return (
    <ControlButton
      className="react-flow__controls-fitview pnv-controls-fit"
      onClick={onClick}
      data-tip={fitButtonTip(offscreen, keys)}
      data-offscreen={offscreen > 0 ? "true" : "false"}
      aria-label={
        offscreen > 0
          ? `Fit the graph to the window. ${offscreen === 1 ? "1 node is" : `${offscreen} nodes are`} off screen`
          : "Fit the graph to the window"
      }
      style={{ position: "relative" }}
    >
      {word ? (
        <span className="pnv-controls-fit-label">Fit</span>
      ) : (
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 30">
          <path d="M3.692 4.63c0-.53.4-.938.939-.938h5.215V0H4.708C2.13 0 0 2.054 0 4.63v5.216h3.692V4.631zM27.354 0h-5.2v3.692h5.17c.53 0 .984.4.984.939v5.215H32V4.631A4.624 4.624 0 0027.354 0zm.954 24.83c0 .532-.4.94-.939.94h-5.215v3.768h5.215c2.577 0 4.631-2.13 4.631-4.707v-5.139h-3.692v5.139zm-23.677.94c-.531 0-.939-.4-.939-.94v-5.138H0v5.139c0 2.577 2.13 4.707 4.708 4.707h5.138V25.77H4.631z" />
        </svg>
      )}
      {offscreen > 0 && (
        <span
          data-testid="offscreen-nodes-indicator"
          data-count={offscreen}
          aria-hidden="true"
          style={{
            position: "absolute",
            top: 2,
            right: 2,
            width: 8,
            height: 8,
            borderRadius: "50%",
            background: "var(--pnv-warning-tag-text)",
            border: "1px solid var(--pnv-surface)",
            pointerEvents: "none",
          }}
        />
      )}
    </ControlButton>
  );
}
