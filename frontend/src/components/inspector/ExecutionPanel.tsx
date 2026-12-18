/**
 * The Execution tab (#868): Run, Learn and Run State in one place. The row of
 * controls (Run, Learn, Execution mode, Reset) and the Inputs fold are the
 * Run panel's; Learning and Run state follow as foldable sections, as in the
 * Inspector (#865). After a run, the results and a chart of the outputs
 * stand beside them.
 */
import { FoldSection } from "@/components/common/FoldSection";
import { useLearnControl } from "@/stores/learnControlStore";
import { LearnPanel } from "./LearnPanel";
import { RunPanel } from "./RunPanel";
import { RunStatePanel } from "./RunStatePanel";

export function ExecutionPanel() {
  const learnable = useLearnControl((s) => s.control.learnable);
  return (
    <RunPanel
      learning={
        <FoldSection
          section="execution.learning"
          title="Learning"
          note={learnable ? undefined : "none"}
          defaultOpen={learnable}
          testId="execution-learning"
        >
          <LearnPanel />
        </FoldSection>
      }
      runState={
        <FoldSection section="execution.run-state" title="Run state" testId="execution-run-state">
          <RunStatePanel />
        </FoldSection>
      }
    />
  );
}
