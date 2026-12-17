/**
 * The three signs for a schedule (#799), the same in the Inspector, beside Run
 * and on the graph. Each always has words with it: the sign is hidden from
 * screen readers, and what holds it has the name.
 *
 * - error: "no entry", a red circle with a white bar. Can't be run until fixed.
 * - warning: a yellow triangle with "!". Runs, but look at this.
 * - condition: a gray clock. Has a condition.
 *
 * Not an octagon, as PsyNeuLink draws controllers and feedback senders, and
 * never a red outline, which is an output node (docs/icon-ontology.md).
 */
import type { CSSProperties } from "react";

export type SignKind = "error" | "warning" | "condition";

export function ScheduleSign({ kind, size, style }: { kind: SignKind; size: number; style?: CSSProperties }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden data-sign={kind} style={{ display: "block", ...style }}>
      {kind === "error" ? (
        <>
          <circle cx="8" cy="8" r="7.25" fill="var(--pnv-danger)" />
          <rect x="3.6" y="6.6" width="8.8" height="2.8" rx="0.6" fill="var(--pnv-surface)" />
        </>
      ) : kind === "warning" ? (
        <>
          <path d="M8 1.6 15 14.2H1z" fill="var(--pnv-warning-border)" stroke="var(--pnv-warning)" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M8 6v4" stroke="var(--pnv-warning-text-on-tint)" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="8" cy="12.1" r="0.9" fill="var(--pnv-warning-text-on-tint)" />
        </>
      ) : (
        <>
          <circle cx="8" cy="8" r="6.75" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 4.2V8l2.6 1.7" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
}
