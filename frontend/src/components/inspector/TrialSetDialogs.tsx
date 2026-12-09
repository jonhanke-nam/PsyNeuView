/**
 * The two dialogs of the trial-set menu (#673): naming a set, and previewing
 * trials read from a file before they go anywhere.
 *
 * Both close the shared ways (#1289): the × in the header, Escape, a click
 * outside, and Cancel.
 */

import { useMemo, useState } from "react";

import { DialogHeader } from "@/components/common/dialog/DialogHeader";
import { useDismiss } from "@/components/common/dialog/useDismiss";
import { Button } from "@/components/common/Button";
import { DIALOG_SCRIM_BOTTOM } from "@/constants/zLayers";
import { formatTensor } from "@/utils/tensorInput";
import { setNameProblem, type ParsedTrials, type TrialSetNode } from "@/utils/trialSets";

const SCRIM = {
  position: "fixed",
  inset: 0,
  bottom: DIALOG_SCRIM_BOTTOM,
  background: "var(--pnv-scrim)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  zIndex: 10000,
} as const;

const BOX = {
  background: "var(--pnv-surface)",
  borderRadius: 12,
  width: "90%",
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
  boxShadow: "var(--pnv-shadow-dialog)",
} as const;

const NAME_FIELD = {
  width: "100%",
  padding: "8px 12px",
  fontSize: "var(--pnv-fs-14)",
  border: "1px solid var(--pnv-border)",
  borderRadius: 6,
  boxSizing: "border-box",
  fontFamily: "var(--pnv-font-mono)",
} as const;

/** The name field's message: the problem, or where the set will go. */
function NameNote({ problem, error }: { problem: string | null; error: string | null }) {
  const text = error ?? problem;
  return (
    <div
      data-testid="trial-set-name-problem"
      role={text ? "alert" : undefined}
      style={{
        minHeight: 18,
        margin: "6px 0 14px",
        fontSize: "var(--pnv-fs-12)",
        color: text ? "var(--pnv-danger)" : "var(--pnv-text-hint)",
      }}
    >
      {text ?? "A Python name: letters, digits and _."}
    </div>
  );
}

/**
 * Ask for a set's name, checked as it is typed. `onSubmit` makes the change
 * and answers null, or what went wrong (shown here, the dialog stays open).
 */
export function TrialSetNameDialog({
  title,
  message,
  initial,
  taken,
  confirm,
  onSubmit,
  onCancel,
}: {
  title: string;
  message: string;
  initial: string;
  taken: string[];
  confirm: string;
  onSubmit: (name: string) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const problem = setNameProblem(name, taken);
  useDismiss(true, onCancel);

  const submit = async () => {
    if (problem || busy) return;
    setBusy(true);
    const why = await onSubmit(name.trim());
    setBusy(false);
    if (why) setError(why);
  };

  return (
    <div style={SCRIM} onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="trial-set-name-title"
        data-testid="trial-set-name-dialog"
        onClick={(e) => e.stopPropagation()}
        style={{ ...BOX, maxWidth: 480 }}
      >
        <DialogHeader title={title} titleId="trial-set-name-title" onClose={onCancel} />
        <div style={{ padding: "16px 28px 24px" }}>
          <div style={{ fontSize: "var(--pnv-fs-13)", color: "var(--pnv-text-body)", marginBottom: 12, lineHeight: 1.5 }}>
            {message}
          </div>
          <input
            data-testid="trial-set-name"
            data-autofocus
            value={name}
            spellCheck={false}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") void submit();
            }}
            aria-invalid={!!(problem || error)}
            style={NAME_FIELD}
          />
          <NameNote problem={name ? problem : null} error={error} />
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button kind="secondary" onClick={onCancel}>
              Cancel
            </Button>
            <Button kind="primary" onClick={() => void submit()} disabled={!!problem || busy} data-testid="trial-set-name-ok">
              {confirm}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** A trial's value as text for the preview: a label, or its numbers. */
function cellText(v: unknown): string {
  if (typeof v === "string") return v;
  if (Array.isArray(v) && v.length === 1 && !Array.isArray(v[0])) return formatTensor(v[0]);
  return formatTensor(v);
}

const PREVIEW_ROWS = 50;

/**
 * What a file gave, before anything is done with it: each trial by node, or,
 * when something is wrong, the file's own rows with each problem marked.
 */
export function TrialImportDialog({
  parsed,
  nodes,
  tabName,
  taken,
  canWrite,
  onLoad,
  onSave,
  onCancel,
}: {
  parsed: ParsedTrials;
  nodes: TrialSetNode[];
  tabName: string;
  taken: string[];
  canWrite: boolean;
  onLoad: () => void;
  onSave: (name: string) => Promise<string | null>;
  onCancel: () => void;
}) {
  const base = parsed.filename.replace(/\.[^.]*$/, "").replace(/[^A-Za-z0-9_]/g, "_").replace(/^(\d)/, "_$1");
  const [name, setName] = useState(/^[A-Za-z]/.test(base) ? base : `trials_${base.replace(/^_+/, "")}`);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useDismiss(true, onCancel);
  const ok = parsed.errors.length === 0;
  const problem = setNameProblem(name, taken);
  const bad = useMemo(() => {
    const s = new Set<string>();
    for (const e of parsed.errors) if (e.row !== null) s.add(`${e.row}|${e.column ?? ""}`);
    return s;
  }, [parsed.errors]);
  const shown = nodes.filter((n) => (n.role === "target" ? parsed.targets : parsed.inputs)[n.varName]);

  const save = async () => {
    if (problem || busy) return;
    setBusy(true);
    const why = await onSave(name.trim());
    setBusy(false);
    if (why) setError(why);
  };

  const th = {
    textAlign: "left",
    padding: "3px 8px",
    borderBottom: "1px solid var(--pnv-border)",
    fontWeight: 600,
    whiteSpace: "nowrap",
  } as const;
  const td = { padding: "3px 8px", borderBottom: "1px solid var(--pnv-border-faint)", fontFamily: "var(--pnv-font-mono)", whiteSpace: "nowrap" } as const;

  return (
    <div style={SCRIM} onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="trial-import-title"
        data-testid="trial-import-dialog"
        onClick={(e) => e.stopPropagation()}
        style={{ ...BOX, maxWidth: 720, maxHeight: "85vh" }}
      >
        <DialogHeader title={`Import trials from ${parsed.filename}`} titleId="trial-import-title" onClose={onCancel} />
        <div style={{ padding: "12px 24px 20px", overflow: "auto", fontSize: "var(--pnv-fs-13)" }}>
          <div data-testid="trial-import-summary" style={{ marginBottom: 10, color: "var(--pnv-text-body)" }}>
            {ok
              ? `${parsed.trials} trial${parsed.trials === 1 ? "" : "s"} for ${shown.map((n) => n.name).join(", ")}` +
                (parsed.epochs ? `, ${parsed.epochs} epochs` : "") + "."
              : `${parsed.errors.length} problem${parsed.errors.length === 1 ? "" : "s"} to fix in the file before it can be used:`}
          </div>
          {!ok && (
            <ul data-testid="trial-import-errors" style={{ margin: "0 0 12px", paddingLeft: 20, color: "var(--pnv-danger)", lineHeight: 1.5 }}>
              {parsed.errors.slice(0, 20).map((e, i) => (
                <li key={i}>{e.message}</li>
              ))}
              {parsed.errors.length > 20 && <li>…and {parsed.errors.length - 20} more.</li>}
            </ul>
          )}
          <div style={{ overflow: "auto", maxHeight: 280, border: "1px solid var(--pnv-border-faint)", borderRadius: 4, marginBottom: 14 }}>
            <table data-testid="trial-import-preview" style={{ borderCollapse: "collapse", fontSize: "var(--pnv-fs-12)", width: "100%" }}>
              {ok ? (
                <>
                  <thead>
                    <tr>
                      <th style={th}>Trial</th>
                      {shown.map((n) => (
                        <th key={n.varName} style={th}>
                          {n.name}
                          {n.role === "target" ? " (target)" : ""}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {Array.from({ length: Math.min(parsed.trials, PREVIEW_ROWS) }, (_, t) => (
                      <tr key={t}>
                        <td style={{ ...td, color: "var(--pnv-text-hint)" }}>{t + 1}</td>
                        {shown.map((n) => (
                          <td key={n.varName} style={td}>
                            {cellText((n.role === "target" ? parsed.targets : parsed.inputs)[n.varName]?.[t])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </>
              ) : (
                <>
                  <thead>
                    <tr>
                      <th style={th}>Row</th>
                      {parsed.header.map((h, c) => (
                        <th key={c} style={th}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.rows.slice(0, PREVIEW_ROWS).map((row, r) => (
                      <tr key={r}>
                        <td style={{ ...td, color: "var(--pnv-text-hint)" }}>{r + 1}</td>
                        {parsed.header.map((h, c) => {
                          const wrong = bad.has(`${r + 1}|${h}`);
                          return (
                            <td
                              key={c}
                              data-bad={wrong ? "true" : undefined}
                              style={wrong ? { ...td, background: "var(--pnv-danger-tint)", color: "var(--pnv-danger)" } : td}
                            >
                              {row[c] ?? ""}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </>
              )}
            </table>
          </div>
          {ok && parsed.trials > PREVIEW_ROWS && (
            <div style={{ marginTop: -8, marginBottom: 12, fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-hint)" }}>
              The first {PREVIEW_ROWS} of {parsed.trials} trials.
            </div>
          )}
          {ok && canWrite && (
            <>
              <label style={{ display: "block", fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-secondary)", marginBottom: 4 }}>
                To keep them, save them as a trial set in the code, named
              </label>
              <input
                data-testid="trial-import-name"
                value={name}
                spellCheck={false}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
                style={NAME_FIELD}
              />
              <NameNote problem={name ? problem : null} error={error} />
            </>
          )}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button kind="secondary" onClick={onCancel}>
              Cancel
            </Button>
            {ok && canWrite && (
              <Button kind="secondary" onClick={() => void save()} disabled={!!problem || busy} data-testid="trial-import-save">
                Save as a set in the code
              </Button>
            )}
            <Button kind="primary" onClick={onLoad} disabled={!ok} data-testid="trial-import-load">
              Load into the {tabName} tab
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
