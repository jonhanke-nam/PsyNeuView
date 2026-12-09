/**
 * "Show details" under a model error: its full traceback, each frame marked by
 * whose code it is (PsyNeuView, PsyNeuLink, your model…), and Copy (#633).
 *
 * The message above it stays short; this is for a reader who wants to know
 * where the fault is, or to paste it into a report. Given the details (a model
 * payload carries them) or only their id (a run or learn reply names it in a
 * header); with an id, the details are fetched when first shown, and come with
 * the versions that ran it, which Copy includes. Beside Copy, "Restart model
 * engine" (#634), the last resort when an error seems to outlast its cause.
 */

import { useState, type CSSProperties, type ReactNode } from "react";
import { Button } from "@/components/common/Button";
import { useModelStore } from "@/stores/modelStore";
import { restartModelEngine } from "@/utils/modelEngine";
import { copyText, fetchErrorDetails, OWNER_LABEL, raisedInSentence, type ErrorDetails, type FrameOwner } from "@/utils/errorDetails";

const TAG: Record<FrameOwner, CSSProperties> = {
  psyneuview: { background: "var(--pnv-primary-tint)", color: "var(--pnv-primary-text-on-tint)" },
  psyneulink: { background: "var(--pnv-warning-tint)", color: "var(--pnv-warning-text-on-tint)" },
  model: { background: "var(--pnv-success-tint)", color: "var(--pnv-success)" },
  python: { background: "var(--pnv-surface-sunken)", color: "var(--pnv-text-hint)" },
  library: { background: "var(--pnv-surface-sunken)", color: "var(--pnv-text-hint)" },
  other: { background: "var(--pnv-surface-sunken)", color: "var(--pnv-text-hint)" },
};

export function ErrorDetailsToggle({
  details,
  errorId,
  extraActions,
}: {
  details?: ErrorDetails | null;
  errorId?: string | null;
  /** More buttons beside Copy (e.g. Restart model engine, #634). */
  extraActions?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [fetched, setFetched] = useState<ErrorDetails | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  if (!details && !errorId) return null;
  const shown = fetched ?? details ?? null;

  const toggle = async (e: React.MouseEvent) => {
    // The error box itself may jump to the error line; this must not.
    e.stopPropagation();
    const next = !open;
    setOpen(next);
    if (next && errorId && !fetched) {
      setLoading(true);
      const got = await fetchErrorDetails(errorId);
      setLoading(false);
      if (got) setFetched(got);
    }
  };

  const copy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    // The kept copy says what ran it (versions, model): wait for it if it's on its way.
    const full = fetched ?? (errorId ? await fetchErrorDetails(errorId) : null) ?? shown;
    if (!full) return;
    if (!fetched && full !== shown) setFetched(full);
    try {
      await navigator.clipboard.writeText(copyText(full));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      data-testid="error-details"
      onClick={(e) => e.stopPropagation()}
      style={{ marginTop: 6, textAlign: "left", pointerEvents: "auto", cursor: "auto", minWidth: 0, maxWidth: "100%" }}
    >
      <Button kind="link" onClick={toggle} aria-expanded={open} data-testid="error-details-toggle">
        {open ? "Hide details" : "Show details"}
      </Button>
      {open && (
        <div style={{ marginTop: 4 }}>
          {loading && !shown && <div style={{ fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-hint)" }}>Loading…</div>}
          {!loading && !shown && (
            <div style={{ fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-hint)" }}>
              The details of this error are no longer kept.
            </div>
          )}
          {shown && (
            <>
              <div style={{ fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-body)", marginBottom: 4, overflowWrap: "anywhere" }}>
                {raisedInSentence(shown)}
              </div>
              <div
                data-testid="error-traceback"
                role="region"
                aria-label="Traceback"
                style={{
                  maxHeight: 260,
                  overflow: "auto",
                  background: "var(--pnv-surface)",
                  border: "1px solid var(--pnv-border-light)",
                  borderRadius: 4,
                  padding: "6px 8px",
                  fontFamily: "var(--pnv-font-mono)",
                  fontSize: "var(--pnv-fs-11)",
                  lineHeight: 1.5,
                  color: "var(--pnv-text-body)",
                  whiteSpace: "pre",
                  userSelect: "text",
                }}
              >
                {[...(shown.chain ?? []), shown].map((part, i, all) => (
                  <div key={i}>
                    {part.frames.map((f, j) => (
                      <div key={j} data-owner={f.owner}>
                        <span
                          style={{ ...TAG[f.owner], borderRadius: 3, padding: "0 4px", marginRight: 6, fontFamily: "inherit" }}
                        >
                          {OWNER_LABEL[f.owner]}
                        </span>
                        {f.line === null ? f.file : `${f.file}:${f.line} in ${f.function}`}
                        {f.code ? <div style={{ paddingLeft: 24, color: "var(--pnv-text-muted)" }}>{f.code}</div> : null}
                      </div>
                    ))}
                    <div style={{ fontWeight: 600, color: "var(--pnv-danger)" }}>
                      {part.message ? `${part.type}: ${part.message}` : part.type}
                    </div>
                    {i < all.length - 1 && (
                      <div style={{ margin: "4px 0", color: "var(--pnv-text-hint)" }}>
                        {"link" in part && part.link === "cause" ? "…which directly caused:" : "…and while handling it:"}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                <Button kind="small" onClick={copy} data-testid="error-details-copy">
                  {copied ? "Copied" : "Copy"}
                </Button>
                <Button
                  kind="small"
                  onClick={(e) => {
                    e.stopPropagation();
                    void restartModelEngine();
                  }}
                  data-testid="error-details-restart-engine"
                  data-tip="Start the processes that build and run models afresh (also in Help)"
                >
                  Restart model engine
                </Button>
                {extraActions}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Whether the open model's error has a traceback to show (#633). */
export function useModelHasErrorDetails(): boolean {
  const details = useModelStore((s) => s.modelErrorDetails);
  const errorId = useModelStore((s) => s.modelErrorId);
  return Boolean(details || errorId);
}

/** "Show details" for the open model's error: its full traceback (#633). */
export function ModelErrorDetails({ extraActions }: { extraActions?: ReactNode } = {}) {
  const details = useModelStore((s) => s.modelErrorDetails);
  const errorId = useModelStore((s) => s.modelErrorId);
  // Keyed by the error, so a new error starts folded.
  return (
    <ErrorDetailsToggle key={errorId ?? details?.text ?? ""} details={details} errorId={errorId} extraActions={extraActions} />
  );
}
