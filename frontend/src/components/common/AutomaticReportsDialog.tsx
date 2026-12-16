/**
 * "See what would be sent" (#796). Nothing has been, and can't be yet, so it says
 * that first and shows what a report would hold now: every fact in words, and
 * the exact data underneath. Both come from the same reply, which the backend
 * has already held to its fixed list.
 *
 * Closes the shared ways (#1289): ×, Escape, a click outside, Close.
 */
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { Z_DIALOG } from "@/constants/zLayers";
import {
  fetchReportPreview,
  useAutomaticReportsStore,
  type Report,
  type ReportFact,
  type ReportRow,
  type ReportValue,
} from "@/stores/automaticReportsStore";
import { Button } from "./Button";
import { DisclosureDetails } from "./Disclosure";
import { DialogHeader } from "./dialog/DialogHeader";
import { useDismiss } from "./dialog/useDismiss";

const note: CSSProperties = { fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-muted)" };
const code: CSSProperties = { fontFamily: "var(--pnv-font-mono)", fontSize: "var(--pnv-fs-12)" };
const cell: CSSProperties = { textAlign: "left", verticalAlign: "top", padding: "3px 12px 3px 0", fontWeight: "normal" };

/** Drawn by App; renders nothing until it is asked for. */
export function AutomaticReportsDialog() {
  const open = useAutomaticReportsStore((s) => s.lookOpen);
  return open ? <Look /> : null;
}

function Look() {
  const setLookOpen = useAutomaticReportsStore((s) => s.setLookOpen);
  const status = useAutomaticReportsStore((s) => s.status);
  const hide = useCallback(() => setLookOpen(false), [setLookOpen]);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useDismiss(true, hide);

  const load = useCallback(() => {
    setError(null);
    setCopied(false);
    fetchReportPreview()
      .then((r) => setReport(r.would_send))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);
  useEffect(load, [load]);

  const exact = report ? JSON.stringify(report, null, 2) : "";

  return (
    <div
      data-testid="automatic-reports-look-backdrop"
      style={{
        position: "fixed", inset: 0, zIndex: Z_DIALOG, display: "flex",
        alignItems: "center", justifyContent: "center", background: "var(--pnv-scrim)",
      }}
      onClick={hide}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="automatic-reports-look-title"
        data-testid="automatic-reports-look"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(760px, 94%)", maxHeight: "85%", display: "flex", flexDirection: "column",
          background: "var(--pnv-surface)", borderRadius: 8, boxShadow: "var(--pnv-shadow-dialog)", overflow: "hidden",
        }}
      >
        <DialogHeader title="See what would be sent" titleId="automatic-reports-look-title" onClose={hide} />
        <div data-testid="automatic-reports-nothing-sent" style={{ padding: "10px 16px", fontSize: "var(--pnv-fs-13)", lineHeight: 1.45, background: "var(--pnv-surface-muted)", borderBottom: "1px solid var(--pnv-border-faint)" }}>
          <strong>Nothing has been sent.</strong> PsyNeuView can't send reports yet. This is what a report would hold
          now; it stays on this computer.{status && !status.on && " Automatic reports are off, so none would be made."}
        </div>
        <div style={{ flex: 1, minHeight: 120, overflow: "auto", padding: "4px 16px 12px", fontSize: "var(--pnv-fs-13)" }}>
          {error && <div data-testid="automatic-reports-look-error" style={{ color: "var(--pnv-danger)", padding: "8px 0" }}>Couldn't put the report together: {error}</div>}
          {!error && !report && <div style={{ color: "var(--pnv-text-hint)", padding: "8px 0" }}>Loading…</div>}
          {report && status?.list.groups.map((g) => (
            <section key={g.name} data-testid={`automatic-reports-group-${g.name}`} style={{ marginTop: 12 }}>
              <h3 style={{ margin: "0 0 4px", fontSize: "var(--pnv-fs-13)", fontWeight: 600 }}>{g.title}</h3>
              <Facts facts={g.facts} row={report[g.name] ?? {}} />
            </section>
          ))}
          {report && (
            <DisclosureDetails summary="The exact data" style={{ marginTop: 14 }} summaryTestId="automatic-reports-exact-toggle">
              <pre data-testid="automatic-reports-exact" style={{ ...code, margin: "6px 0 0", whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.45 }}>
                {exact}
              </pre>
            </DisclosureDetails>
          )}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "10px 16px", borderTop: "1px solid var(--pnv-border-faint)" }}>
          <Button kind="secondary" onClick={load} data-testid="automatic-reports-look-refresh" data-tip="Put the report together again">
            Refresh
          </Button>
          <Button
            kind="secondary"
            disabled={!report}
            data-testid="automatic-reports-look-copy"
            data-tip="Copy the exact data"
            onClick={() => {
              void navigator.clipboard?.writeText(exact).then(() => setCopied(true), () => setCopied(false));
            }}
          >
            {copied ? "Copied" : "Copy"}
          </Button>
          <Button kind="primary" isDefault onClick={hide} data-testid="automatic-reports-look-close">
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}

const isRows = (v: ReportValue | undefined): v is ReportRow[] => Array.isArray(v);

/** Facts as label and value, one per line; lists of rows as tables or blocks. */
function Facts({ facts, row }: { facts: ReportFact[]; row: ReportRow }) {
  return (
    <>
      {facts.map((f) => {
        const value = row[f.name];
        if (f.rows) return <RowsOf key={f.name} fact={f} rows={isRows(value) ? value : []} alone={facts.length === 1} />;
        return (
          <div key={f.name} style={{ display: "flex", gap: 12, padding: "2px 0" }}>
            <span style={{ width: 190, flexShrink: 0, color: "var(--pnv-text-secondary)" }}>{f.label}</span>
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
              {value === undefined ? <span style={note}>{f.name === "install_id" ? "none while this is off" : "left out"}</span> : String(value)}
            </span>
          </div>
        );
      })}
    </>
  );
}

function RowsOf({ fact, rows, alone }: { fact: ReportFact; rows: ReportRow[]; alone: boolean }) {
  const columns = fact.rows!;
  const title = alone ? null : <div style={{ color: "var(--pnv-text-secondary)", padding: "2px 0" }}>{fact.label}</div>;
  if (rows.length === 0) {
    return (
      <div style={{ display: "flex", gap: 12, padding: "2px 0" }}>
        {!alone && <span style={{ width: 190, flexShrink: 0, color: "var(--pnv-text-secondary)" }}>{fact.label}</span>}
        <span style={note}>none since PsyNeuView started</span>
      </div>
    );
  }
  // An error holds a list of places: a block each, not a table.
  if (columns.some((c) => c.rows)) {
    return (
      <>
        {title}
        {rows.map((r, i) => (
          <div key={i} data-testid="automatic-reports-error" style={{ borderLeft: "2px solid var(--pnv-border)", paddingLeft: 10, marginBottom: 8 }}>
            {columns.map((c) => {
              const v = r[c.name];
              if (!isRows(v)) return <Facts key={c.name} facts={c.rows ? [] : [c]} row={r} />;
              return (
                <DisclosureDetails key={c.name} summary={`${c.label} (${v.length})`} style={{ padding: "2px 0" }}>
                  <div style={{ ...code, paddingLeft: 16, overflowWrap: "anywhere" }}>
                    {v.map((p, j) => (
                      <div key={j}>{`${p.file}, line ${p.line}${p.function ? `, ${p.function}` : ""}`}</div>
                    ))}
                  </div>
                </DisclosureDetails>
              );
            })}
          </div>
        ))}
      </>
    );
  }
  return (
    <>
      {title}
      <div style={{ maxHeight: 280, overflow: "auto" }}>
      <table style={{ borderCollapse: "collapse", fontSize: "var(--pnv-fs-12)", fontVariantNumeric: "tabular-nums" }}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.name} style={{ ...cell, color: "var(--pnv-text-muted)", verticalAlign: "bottom" }}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} style={{ borderTop: "1px solid var(--pnv-border-faint)" }}>
              {columns.map((c) => (
                <td key={c.name} style={cell}>{r[c.name] === undefined ? "" : String(r[c.name])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </>
  );
}
