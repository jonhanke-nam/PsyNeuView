/**
 * The Inspector's Learning section (#657): what learning the code adds to a
 * composition or to the selected nodes, each with Remove, and "Add learning…"
 * to open the dialog. For an AutodiffComposition it says learning is built in.
 */

import { useEffect } from "react";

import { Button } from "@/components/common/Button";
import { FoldSection } from "@/components/common/FoldSection";
import { useModelStore } from "@/stores/modelStore";
import {
  canAddLearningToComposition,
  canAddLearningToSelection,
  learningTouching,
  openAddLearningForComposition,
  openAddLearningForSelection,
  pathwayNode,
  removeLearning,
  useLearningCalls,
} from "@/utils/learningPathway";

/**
 * Whether there is no learning to show (#865): not an AutodiffComposition, no
 * learning PsyNeuLink reports for the composition, and none in the code.
 * The model view starts the section folded then, with "none" in its header.
 */
export function noLearning(
  meta: { isAutodiff?: boolean; hasLearning?: boolean } | undefined,
  inCode: number,
  forSelection = false,
): boolean {
  return !meta?.isAutodiff && !(meta?.hasLearning && !forSelection) && inCode === 0;
}

export function LearningSection({
  composition,
  selectionIds,
  scale,
  fold,
}: {
  composition: string | null;
  /** A foldable section (#865) remembered under this name: folded, and "none" in its header, when there is no learning. */
  fold?: string;
  /** The selected nodes; empty for a whole composition. */
  selectionIds?: string[];
  scale: (px: number) => number;
}) {
  const source = useModelStore((s) => s.source);
  const nodes = useModelStore((s) => s.nodes);
  useModelStore((s) => s.edges); // the pathway, for canAdd
  const meta = useModelStore((s) => (composition ? s.compositionMeta[composition] : undefined));
  const calls = useLearningCalls((s) => s.calls);
  const enabled = useLearningCalls((s) => s.enabledNodes);
  useEffect(() => {
    if (source) void useLearningCalls.getState().refresh(source);
  }, [source]);
  if (!composition) return null;

  const ids = selectionIds ?? [];
  const vars = ids
    .map((id) => pathwayNode(nodes.find((n) => n.id === id) as never)?.varName)
    .filter((v): v is string => !!v);
  const forSelection = ids.length > 0;
  const shown = forSelection
    ? learningTouching(vars, calls, enabled)
    : { calls: calls.filter((c) => c.composition === composition), nodes: enabled.map((e) => e.varName) };
  // Offered only when some learning type fits (#657): never an action that can only fail.
  const canAdd = forSelection ? canAddLearningToSelection(ids) : canAddLearningToComposition(composition);
  // A node with no learning that none can be added to: nothing to say.
  if (forSelection && !canAdd && shown.calls.length === 0 && shown.nodes.length === 0 && !meta?.isAutodiff) return null;
  const heading = {
    fontSize: scale(12), fontWeight: 600, color: "var(--pnv-text-body)", marginBottom: 6,
    borderBottom: "1px solid var(--pnv-border-faint)", paddingBottom: 3,
  } as const;

  const none = noLearning(meta, shown.calls.length + shown.nodes.length, forSelection);
  const body = (
    <>
      {meta?.isAutodiff ? (
        <div style={{ color: "var(--pnv-text-muted)" }}>
          An AutodiffComposition: learning is built in. Train it with Learn, in the Execution tab.
        </div>
      ) : (
        <>
          {shown.calls.map((c) => (
            <div key={c.line} data-testid="inspector-learning-call" style={{ display: "flex", alignItems: "baseline", gap: 8, padding: "2px 0" }}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <strong>{c.kind === "td" ? "TD" : c.kind.charAt(0).toUpperCase() + c.kind.slice(1)}</strong>{" "}
                along <span style={{ fontFamily: "var(--pnv-font-mono)" }}>{c.names.join(" → ")}</span>
                <span style={{ color: "var(--pnv-text-faint)", marginLeft: 6 }}>line {c.line}</span>
              </span>
              <Button kind="small" data-testid="inspector-learning-remove" onClick={() => void removeLearning([c], [])}>
                Remove
              </Button>
            </div>
          ))}
          {shown.nodes.map((v) => (
            <div key={v} style={{ display: "flex", alignItems: "baseline", gap: 8, padding: "2px 0" }}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ fontFamily: "var(--pnv-font-mono)" }}>{v}</span> learns by itself (enable_learning=True)
              </span>
              <Button kind="small" onClick={() => void removeLearning([], [v])}>
                Remove
              </Button>
            </div>
          ))}
          {shown.calls.length === 0 && shown.nodes.length === 0 && (
            <div style={{ color: "var(--pnv-text-muted)", marginBottom: 4 }}>
              {forSelection ? "No learning on these nodes." : "No learning pathway in this composition."}
            </div>
          )}
          {canAdd && (
          <div style={{ marginTop: 4 }}>
            <Button
              kind="small"
              data-testid="inspector-add-learning"
              onClick={() => (forSelection ? openAddLearningForSelection(ids) : openAddLearningForComposition(composition))}
            >
              {forSelection && ids.length > 1 ? "Add learning to this pathway…" : "Add learning…"}
            </Button>
          </div>
          )}
        </>
      )}
    </>
  );
  if (fold) {
    return (
      <FoldSection section={fold} title="Learning" note={none ? "none" : undefined} defaultOpen={!none} fontPx={scale} testId="inspector-learning">
        <div style={{ fontSize: scale(12) }}>{body}</div>
      </FoldSection>
    );
  }
  return (
    <div data-testid="inspector-learning" style={{ marginBottom: 16, fontSize: scale(12) }}>
      <div style={heading}>Learning</div>
      {body}
    </div>
  );
}
