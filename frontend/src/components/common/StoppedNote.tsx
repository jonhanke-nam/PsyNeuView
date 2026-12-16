/**
 * "Stopped at 1,000 passes in trial 1, waiting for DECISION to run." (#799)
 *
 * Wherever a run's results are shown, when its trial reached the limit on
 * passes: the Run tab, Run State, the trace bar, a node's trajectory and its
 * Scheduling section. It never looks like a run that finished.
 */
import { useRunResults, type StoppedRun } from "@/stores/runResultsStore";
import { Button } from "./Button";
import { ScheduleSign } from "./ScheduleSign";
import { openSettings } from "./settings/sections";

interface Props {
  testId: string;
  /** Also what was kept, and where the limit is set (the Run tab). */
  full?: boolean;
  /** A tighter version for a bar (the trace bar): the rest is in its tooltip. */
  compact?: boolean;
}

export function StoppedNote({ testId, full = false, compact = false }: Props) {
  const stopped = useRunResults((s) => s.results?.stopped);
  if (!stopped) return null;
  return (
    <div
      role={full ? "alert" : undefined} data-testid={testId} data-tip={compact ? stopped.message : undefined}
      style={{
        display: "flex", gap: 6, alignItems: compact ? "center" : "flex-start", margin: compact ? 0 : "4px 0 8px", padding: compact ? "1px 6px" : "6px 8px",
        border: "1px solid var(--pnv-warning-border)", borderRadius: 4, background: "var(--pnv-warning-tint)", color: "var(--pnv-warning-text-on-tint)",
        fontSize: compact ? "var(--pnv-fs-11)" : "var(--pnv-fs-12)",
      }}
    >
      <ScheduleSign kind="warning" size={14} style={{ flexShrink: 0, marginTop: compact ? 0 : 1 }} />
      <span>
        {compact ? <>{stoppedShort(stopped)}<span className="pnv-sr-only">. {stopped.message}</span></> : stopped.message}
        {full && (
          <>
            {" "}{keptWords(stopped)} You can step through all it recorded, trial {stopped.trial} included.{" "}
            <Button kind="link" data-testid={`${testId}-limit`} onClick={() => openSettings("general")}>Change the limit…</Button>
          </>
        )}
      </span>
    </div>
  );
}

const keptWords = ({ trial, epoch }: StoppedRun) =>
  epoch ? "" : trial === 1 ? "No trial finished." : trial === 2 ? "Trial 1 finished, and is below." : `Trials 1 to ${trial - 1} finished, and are below.`;

export const stoppedShort = (s: StoppedRun) => `Stopped in trial ${s.trial}`;
