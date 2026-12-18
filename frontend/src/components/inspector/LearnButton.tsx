/**
 * The Execution tab's Learn button (#868), in the row with Run, Execution
 * mode and Reset. The Learning section below keeps the training settings
 * and results and publishes what the button needs (learnControlStore).
 * Grayed out, with the reason as its tooltip, when the model can't learn.
 * Its shortcut (⇧⌘Enter on a Mac) is named in its tooltip.
 *
 * While training it becomes Stop learning (#882): the button you clicked
 * stops what it started, and ⌘. does the same. The progress
 * ("Learning… epoch 3/20") stands beside it.
 */
import { useEffect } from "react";
import { Button } from "@/components/common/Button";
import { useLearnControl } from "@/stores/learnControlStore";
import { registerCommand } from "@/shortcuts/commands";
import { useShortcutKeys } from "@/shortcuts/useAppShortcuts";

export function LearnButton() {
  const c = useLearnControl((s) => s.control);
  const learnKeys = useShortcutKeys("execution.learn");
  const stopKeys = useShortcutKeys("app.stop");
  // ⌘. stops the training (#882), as it stops a run; it declines when no
  // training is going, so the key goes on.
  useEffect(
    () =>
      registerCommand("learn.stop", () => {
        const now = useLearnControl.getState().control;
        if (!now.busy || !now.cancel) return false;
        now.cancel();
      }),
    [],
  );
  if (c.busy) {
    return (
      <>
        <Button
          kind="secondary" size="compact"
          data-testid="execution-learn"
          onClick={() => c.cancel?.()}
          disabled={!c.cancel || !!c.stopping}
          data-tip={`Stop the training${stopKeys ? ` (${stopKeys})` : ""}`}
          style={{ whiteSpace: "nowrap" }}
        >
          {c.stopping ? "Stopping…" : "Stop learning"}
        </Button>
        <span data-testid="learn-progress" style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-secondary)", whiteSpace: "nowrap" }}>
          {c.progress ?? "Learning…"}
        </span>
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
