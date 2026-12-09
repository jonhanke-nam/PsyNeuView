/**
 * "Hidden on the graph, as in show_graph: learning parts (3 nodes). Show
 * learning" (#527).
 *
 * The graph and the show_graph tab share one Learning and one Controller
 * choice. With either off, the graph leaves those parts out, as show_graph
 * does; this line says so for as long as they are hidden, with the action
 * that shows them again (design principle 3: nothing hidden silently). It
 * has no ×: hiding the line would hide the parts silently after all.
 *
 * Like the other strips, it sits between the graph toolbar and the canvas, so
 * it covers nothing on the graph.
 */

import { Button } from "@/components/common/Button";
import { useGraphSettings } from "@/stores/graphSettingsStore";
import { useModelStore } from "@/stores/modelStore";
import { rebuildGraph } from "@/utils/graphView";
import { hiddenPartsMessage } from "@/utils/viewParts";

export function HiddenPartsNotice() {
  const counts = useModelStore((s) => s.hiddenViewParts);
  const hasGraph = useModelStore((s) => s.nodes.length > 0);
  const message = hiddenPartsMessage(counts);
  if (!message || !hasGraph) return null;

  const show = (which: "learning" | "controller") => {
    const gs = useGraphSettings.getState();
    if (which === "learning") gs.setShowLearning(true);
    else gs.setShowController(true);
    void rebuildGraph();
  };

  return (
    <div
      role="status"
      data-testid="hidden-parts-notice"
      style={{
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "2px 8px 2px 12px",
        background: "var(--pnv-surface-sunken)",
        borderBottom: "1px solid var(--pnv-border-faint)",
        color: "var(--pnv-text-secondary)",
        fontSize: "var(--pnv-fs-12)",
        lineHeight: 1.5,
      }}
    >
      <span data-testid="hidden-parts-message" style={{ flex: 1, minWidth: 0 }}>
        {message}
      </span>
      {counts.learning > 0 && (
        <Button
          kind="small"
          data-testid="hidden-parts-show-learning"
          data-tip="Show the learning mechanisms, their targets and learning projections, on the graph and in the show_graph tab"
          onClick={() => show("learning")}
        >
          Show learning
        </Button>
      )}
      {counts.controller > 0 && (
        <Button
          kind="small"
          data-testid="hidden-parts-show-controller"
          data-tip="Show the controller and its objective mechanism, on the graph and in the show_graph tab"
          onClick={() => show("controller")}
        >
          Show the controller
        </Button>
      )}
    </div>
  );
}
