/**
 * A projection that learns, drawn as show_graph draws it with learning shown
 * (#469): a diamond of its own between its sender and receiver, named after
 * the projection. The line from the sender ends at it with no arrowhead, an
 * arrow leaves it for the receiver, and the learning projection that changes
 * its weights ends on it (showgraph.py, `_render_projection_as_node`).
 *
 * It stands for the projection, not a node of the model: a click selects the
 * projection, and the Inspector shows it. It has show_graph's proportions
 * (utils/nodeBox.ts shapedBoxFor, a diamond) and its outline is in
 * show_graph's colour for the projection. It exists only while learning is
 * shown, and no layout saves its place: it sits where the layout puts it.
 */

import { memo, useMemo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { useGraphSettings, type GraphDirection } from "@/stores/graphSettingsStore";
import { useModelStore } from "@/stores/modelStore";
import { outlineThickness, shapedBoxFor } from "@/utils/nodeBox";
import { NODE_OUTLINE_SELECTED_EXTRA, useNodeOutlineWidth } from "@/stores/nodeOutlineStore";
import { shapeTooltip } from "@/utils/nodeShape";
import type { LearnedProjectionData } from "@/utils/learnedProjections";
import { NodeShapeOutline } from "./NodeShapeOutline";

function handlePositions(dir: GraphDirection): { input: Position; output: Position } {
  switch (dir) {
    case "BT": return { input: Position.Bottom, output: Position.Top };
    case "LR": return { input: Position.Left, output: Position.Right };
    case "RL": return { input: Position.Right, output: Position.Left };
    default: return { input: Position.Top, output: Position.Bottom };
  }
}

export const LearnedProjectionNode = memo(function LearnedProjectionNode({ data }: NodeProps) {
  const d = data as unknown as LearnedProjectionData;
  const direction = useGraphSettings((s) => s.direction);
  const showNodeNames = useGraphSettings((s) => s.showNodeNames);
  const borderWidth = useNodeOutlineWidth();
  // Selected when its projection is: by a click here or on either half of its line.
  const selected = useModelStore((s) => s.selectedEdgeId === d.projectionId);
  const strokeWidth = selected ? borderWidth + NODE_OUTLINE_SELECTED_EXTRA : borderWidth;
  // Its box allows for the heaviest outline, so selecting it doesn't resize it.
  const box = useMemo(
    () => shapedBoxFor(d.label, "diamond", outlineThickness(false, borderWidth + NODE_OUTLINE_SELECTED_EXTRA)),
    [d.label, borderWidth],
  );
  const { input, output } = handlePositions(direction);
  const hidden = { opacity: 0, width: 1, height: 1, minWidth: 0, minHeight: 0, border: "none" };

  return (
    <div
      data-testid="learned-projection-body"
      data-node-shape="diamond"
      data-selected={selected ? "true" : undefined}
      data-tip={`${d.label}. ${shapeTooltip("diamond")}`}
      style={{
        position: "relative",
        width: box.width,
        height: box.height,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        boxSizing: "border-box",
        cursor: "pointer",
      }}
    >
      <NodeShapeOutline
        shape="diamond"
        stroke={d.stroke}
        strokeWidth={strokeWidth}
        fill="var(--pnv-surface)"
        ring={selected ? "color-mix(in srgb, var(--pnv-selection-border) 40%, transparent)" : undefined}
        shadow={selected ? "drop-shadow(var(--pnv-shadow-node-raised))" : "drop-shadow(var(--pnv-shadow-node))"}
      />
      {showNodeNames && (
        <div
          data-testid="node-name"
          style={{ fontSize: 14, fontWeight: 600, color: "var(--pnv-text)", whiteSpace: "pre", textAlign: "center" }}
        >
          {d.label}
        </div>
      )}
      {/* Where the line from the sender ends and the arrow to the receiver
          starts, for when edges attach at fixed points. */}
      <Handle type="target" position={input} isConnectable={false} style={hidden} />
      <Handle type="source" position={output} isConnectable={false} style={hidden} />
    </div>
  );
});
