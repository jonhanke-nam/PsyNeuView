/**
 * Tells the canvas's CSS its zoom and the marks' size (#609 B1).
 *
 * The run badges ("1/5") and the value pill keep one size on screen at any
 * zoom: they scale themselves by the inverse of `--pnv-canvas-zoom`, at the
 * size `--pnv-canvas-mark-size` (Settings ▸ Appearance ▸ Run Timestep). This
 * sets both on React Flow's own element, so the nodes read them from CSS and
 * none of them redraws as the canvas zooms. Rendered inside <ReactFlow>.
 */

import { useEffect } from "react";
import { useStore } from "@xyflow/react";
import { canvasMarkVars, useCanvasMarkSizeStore } from "@/stores/canvasMarkSizeStore";

export function CanvasZoomVar() {
  const zoom = useStore((s) => s.transform[2]);
  const domNode = useStore((s) => s.domNode);
  const size = useCanvasMarkSizeStore((s) => s.size);
  useEffect(() => {
    if (!domNode) return;
    for (const [name, value] of Object.entries(canvasMarkVars(zoom, size))) {
      domNode.style.setProperty(name, value);
    }
  }, [domNode, zoom, size]);
  return null;
}
