/**
 * The Execution tab's Learn button (#868), in the row with Run, Execution
 * mode and Reset. The Learning section below keeps the training settings
 * and results and publishes what the button needs (learnControlStore).
 * Grayed out, with the reason as its tooltip, when the model can't learn.
 * Its shortcut (⇧⌘Enter on a Mac) is named in its tooltip.
 */
import { Button } from "@/components/common/Button";
import { useLearnControl } from "@/stores/learnControlStore";
import { useShortcutKeys } from "@/shortcuts/useAppShortcuts";

export function LearnButton() {
  const c = useLearnControl((s) => s.control);
  const learnKeys = useShortcutKeys("execution.learn");
  if (c.busy) {
    return (
      <>
        <Button kind="secondary" size="compact" data-testid="execution-learn" disabled style={{ whiteSpace: "nowrap" }}>
          {c.progress ?? "Learning…"}
        </Button>
        <Button
          kind="secondary" size="compact"
          data-testid="learn-cancel"
          onClick={() => c.cancel?.()}
          data-tip="Stop the training"
          style={{ whiteSpace: "nowrap" }}
        >
          Cancel
        </Button>
      </>
    );
  }
  const why = c.why;
  return (
    <Button
      kind="secondary" size="compact"
      data-testid="execution-learn"
      disabled={!!why || !c.start}
      onClick={() => c.start?.()}
      data-tip={why ?? `Train the model with the settings under Learning${learnKeys ? ` (${learnKeys})` : ""}`}
      style={{ whiteSpace: "nowrap" }}
    >
      Learn
    </Button>
  );
}
