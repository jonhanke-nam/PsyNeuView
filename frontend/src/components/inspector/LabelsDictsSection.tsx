/**
 * PsyNeuLink's value labels in the Inspector (#459, step 1: view only).
 *
 * A Mechanism can name whole port values with labels, set in the model with
 * ``params={pnl.INPUT_LABELS_DICT: {...}}`` / ``pnl.OUTPUT_LABELS_DICT``.
 * The backend sends them per port as ``labelsDicts``; this shows an
 * "Input labels" and an "Output labels" section, grouped by port, one row
 * per label: ``red = [1, 0, 0]``. A node without labels shows nothing.
 */

import { DisclosureDetails } from "@/components/common/Disclosure";
import type { LabelsDictGroup, LabelsDicts } from "@/types/model";

/** A label's value as the row shows it: ``[1, 0, 0]``, nested lists kept. */
export function formatLabelValue(value: unknown, valueText?: string): string {
  if (value === null || value === undefined) return valueText ?? "";
  if (Array.isArray(value)) return `[${value.map((v) => formatLabelValue(v)).join(", ")}]`;
  return String(value);
}

function PortGroup({
  kind,
  group,
  s,
}: {
  kind: "input" | "output";
  group: LabelsDictGroup;
  s: (base: number) => number;
}) {
  const unknownPort = group.portIndex === null;
  const portId = unknownPort ? `key-${group.portKey ?? "unknown"}` : String(group.portIndex);
  return (
    <div data-testid={`labels-${kind}-port-${portId}`} style={{ marginBottom: 6 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 6, marginBottom: 2 }}>
        <span style={{ fontSize: s(12), fontWeight: 600, color: "var(--pnv-text-muted)" }}>
          {unknownPort ? group.portKey : group.portName}
        </span>
        {unknownPort ? (
          <span
            style={{ fontSize: s(11), color: "var(--pnv-warning-text)" }}
            title="PsyNeuLink keeps these labels but no port has this name or index, so it will refuse them as inputs."
          >
            no such port
          </span>
        ) : (
          <span
            style={{ fontSize: s(11), color: "var(--pnv-text-faint)" }}
            title={group.fromShorthand
              ? "Written as plain label: value entries, which PsyNeuLink applies to port 0 only."
              : `Labels for ${kind} port ${group.portIndex}.`}
          >
            port {group.portIndex}{group.fromShorthand ? " (shorthand)" : ""}
          </span>
        )}
      </div>
      {group.labels.map((entry) => (
        <div
          key={entry.label}
          data-testid={`labels-${kind}-row`}
          style={{ paddingLeft: 4, fontSize: s(12), fontFamily: "var(--pnv-font-mono)", lineHeight: 1.5 }}
        >
          <span style={{ color: "var(--pnv-text-body)" }}>{entry.label}</span>
          <span style={{ color: "var(--pnv-text-faint)" }}> = </span>
          <span style={{ color: "var(--pnv-text-muted)" }}>{formatLabelValue(entry.value, entry.valueText)}</span>
        </div>
      ))}
    </div>
  );
}

function OneKind({
  kind,
  groups,
  s,
}: {
  kind: "input" | "output";
  groups: LabelsDictGroup[];
  s: (base: number) => number;
}) {
  const count = groups.reduce((n, g) => n + g.labels.length, 0);
  return (
    <DisclosureDetails
      defaultOpen
      testId={`labels-${kind}-section`}
      summaryTestId={`labels-${kind}-summary`}
      style={{ minWidth: 180 }}
      summaryStyle={{
        fontSize: s(13), fontWeight: 600, color: "var(--pnv-text-body)", cursor: "pointer",
        userSelect: "none", marginBottom: 6, borderBottom: "1px solid var(--pnv-border-faint)", paddingBottom: 3,
      }}
      summary={
        <span title={`PsyNeuLink's ${kind}_labels_dict: names for whole ${kind} port values, read from the model.`}>
          {kind === "input" ? "Input labels" : "Output labels"} ({count})
        </span>
      }
    >
      {groups.map((g, i) => (
        <PortGroup key={`${g.portIndex ?? g.portKey}-${g.fromShorthand}-${i}`} kind={kind} group={g} s={s} />
      ))}
    </DisclosureDetails>
  );
}

export function LabelsDictsSection({
  labelsDicts,
  fontScale = 1,
}: {
  labelsDicts?: LabelsDicts | null;
  fontScale?: number;
}) {
  const input = labelsDicts?.input ?? [];
  const output = labelsDicts?.output ?? [];
  if (input.length === 0 && output.length === 0) return null;
  const s = (base: number) => Math.round(base * fontScale);
  return (
    <>
      {input.length > 0 && <OneKind kind="input" groups={input} s={s} />}
      {output.length > 0 && <OneKind kind="output" groups={output} s={s} />}
    </>
  );
}
