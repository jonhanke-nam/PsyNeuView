/**
 * "Stopped at 1,000 passes in trial 1, waiting for DECISION to run." (#799)
 *
 * Wherever a run's results are shown, when its trial reached the limit on
 * passes: Run State, the trace bar and a node's trajectory. The Run tab also
 * says why, with what would fix it (inspector/scheduling/RunStopped.tsx). It
 * never looks like a run that finished.
 */
import { useRunResults, type StoppedRun } from "@/stores/runResultsStore";
import { ScheduleSign } from "./ScheduleSign";

interface Props {
  testId: string;
  /** A tighter version for a bar (the trace bar): the rest is in its tooltip. */
  compact?: boolean;
}

export function StoppedNote({ testId, compact = false }: Props) {
  const stopped = useRunResults((s) => s.results?.stopped);
  if (!stopped) return null;
  return (
    <div
      data-testid={testId} data-tip={compact ? stopped.message : undefined}
      style={{
        display: "flex", gap: 6, alignItems: compact ? "center" : "flex-start", margin: compact ? 0 : "4px 0 8px", padding: compact ? "1px 6px" : "6px 8px",
        border: "1px solid var(--pnv-warning-border)", borderRadius: 4, background: "var(--pnv-warning-tint)", color: "var(--pnv-warning-text-on-tint)",
        fontSize: compact ? "var(--pnv-fs-11)" : "var(--pnv-fs-12)",
      }}
    >
      <ScheduleSign kind="warning" size={14} style={{ flexShrink: 0, marginTop: compact ? 0 : 1 }} />
      <span>{compact ? <>{stoppedShort(stopped)}<span className="pnv-sr-only">. {stopped.message}</span></> : stopped.message}</span>
    </div>
  );
}

export const stoppedShort = (s: StoppedRun) => `Stopped in trial ${s.trial}`;
