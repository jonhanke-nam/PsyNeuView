/**
 * The one "out of date" note every derived view shows (#674).
 *
 * "Out of date: the inputs changed since this run. Run again". The view's old
 * values stay on screen, dimmed with `STALE_STYLE`; this note says why and
 * offers the one action that brings them up to date. Nothing moves or
 * animates, so it needs nothing for Reduce motion.
 */
import { Button } from "./Button";
import { outOfDateText, type InputKey } from "@/stores/computedFrom";

interface OutOfDateNoteProps {
  /** What changed, from `changedInputs`; the first is the one named. */
  because: InputKey[];
  /** What the view was computed by: "this run", "this training", "this picture". */
  since?: string;
  /** The one action, or none when there is nowhere to act from. */
  onRefresh?: (() => void) | null;
  refreshLabel?: string;
  disabled?: boolean;
  testId?: string;
  /** A tighter version for a bar (the trace bar). */
  compact?: boolean;
}

export function OutOfDateNote({
  because,
  since = "this run",
  onRefresh,
  refreshLabel = "Run again",
  disabled = false,
  testId = "out-of-date-note",
  compact = false,
}: OutOfDateNoteProps) {
  if (because.length === 0) return null;
  return (
    <div
      data-testid={testId}
      data-because={because.join(" ")}
      role="status"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        margin: compact ? 0 : "4px 0 8px",
        padding: compact ? "1px 6px" : "6px 8px",
        border: "1px solid var(--pnv-warning-border)",
        borderRadius: 4,
        background: "var(--pnv-warning-tint)",
        color: "var(--pnv-warning-text-on-tint)",
        fontSize: compact ? "var(--pnv-fs-11)" : "var(--pnv-fs-12)",
      }}
    >
      <span style={{ flex: compact ? undefined : 1 }}>{outOfDateText(because, since)}</span>
      {onRefresh && (
        <Button
          kind={compact ? "link" : "small"}
          onClick={onRefresh}
          disabled={disabled}
          data-testid={`${testId}-refresh`}
        >
          {refreshLabel}
        </Button>
      )}
    </div>
  );
}
