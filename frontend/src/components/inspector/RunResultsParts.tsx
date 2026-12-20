/**
 * The pieces of the Execution tab's run results (#611): a value written as
 * "port value" and folded when long, the role square and the color key, the
 * current timestep's chip, and the results grid (Settings ▸ Appearance ▸ Run
 * results ▸ Show results as ▸ Grid), whose rows open their trial's card.
 */

import { Fragment, useMemo, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { Button } from "@/components/common/Button";
import { DisclosureArrow } from "@/components/common/Disclosure";
import {
  colourKeyRoles,
  foldButtonText,
  foldParts,
  gridCellText,
  partsText,
  shownColumns,
  type GridColumn,
  type ValuePart,
} from "@/utils/runResultsView";

const stop = (e: MouseEvent) => e.stopPropagation();

/** A node's role color as a small square, with its role for screen readers. */
export function RoleSquare({ color, role }: { color: string; role: string }) {
  return (
    <span data-testid="run-role-square" data-role={role} style={{ display: "inline-flex", alignItems: "center", flexShrink: 0 }}>
      <span
        aria-hidden="true"
        style={{
          display: "inline-block",
          width: 10,
          height: 10,
          borderRadius: 2,
          background: color,
          boxShadow: "inset 0 0 0 1px var(--pnv-border-faint)",
        }}
      />
      <span className="pnv-sr-only">{role}</span>
    </span>
  );
}

/** The roles' colors above the cards or the grid, in words (#611). */
export function ColourKey({ entries }: { entries: { role: string; color: string }[] }) {
  const order = colourKeyRoles(entries.map((e) => e.role));
  const colorOf = new Map(entries.map((e) => [e.role, e.color]));
  if (order.length === 0) return null;
  return (
    <div
      data-testid="run-results-color-key"
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: "4px 12px",
        fontSize: "var(--pnv-fs-11)",
        color: "var(--pnv-text-secondary)",
        marginBottom: 6,
      }}
    >
      <span style={{ fontWeight: 600 }}>Node colors, as on the graph:</span>
      {order.map((role) => (
        <span key={role} data-testid="run-results-color-key-entry" data-role={role} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          <RoleSquare color={colorOf.get(role)!} role="" />
          {role}
        </span>
      ))}
      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
        <span
          aria-hidden="true"
          style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: "var(--pnv-step-active-row)", boxShadow: "inset 0 0 0 1px var(--pnv-step-active-ring)" }}
        />
        running at this timestep
      </span>
    </div>
  );
}

/**
 * A value as "red_word 1 · green_word 0" (names in the body's type, numbers
 * in code type), or the bare numbers; folded after `foldAfter` values with
 * "show all N". `text` stands in when the value isn't one vector of numbers.
 */
export function ValueParts({
  parts,
  text,
  foldAfter,
  testId,
}: {
  parts: ValuePart[] | null;
  text: string;
  foldAfter: number;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  if (!parts) {
    return (
      <span data-testid={testId} style={{ color: "var(--pnv-text-body)", fontFamily: "var(--pnv-font-mono)", wordBreak: "break-all" }}>
        {text}
      </span>
    );
  }
  const { shown, hidden } = foldParts(parts, foldAfter, open);
  const named = parts.some((p) => p.name !== null);
  return (
    <span data-testid={testId} data-text={partsText(parts)} style={{ color: "var(--pnv-text-body)", minWidth: 0, overflowWrap: "anywhere" }}>
      {shown.map((p, i) => (
        <Fragment key={i}>
          {i > 0 && (named ? <span style={{ color: "var(--pnv-text-secondary)" }}> · </span> : " ")}
          <span style={{ whiteSpace: "nowrap" }}>
            {p.name !== null && <span style={{ color: "var(--pnv-text-secondary)" }}>{p.name} </span>}
            <span style={{ fontFamily: "var(--pnv-font-mono)", fontWeight: 600 }}>{p.value}</span>
          </span>
        </Fragment>
      ))}
      {(hidden > 0 || open) && parts.length > foldAfter + 1 && (
        <>
          {" "}
          <Button
            kind="link"
            data-testid={testId ? `${testId}-fold` : "run-value-fold"}
            aria-expanded={open}
            onClick={(e) => {
              e.stopPropagation();
              setOpen((o) => !o);
            }}
            data-tip={open ? `Show the first ${foldAfter} values only` : `Show all ${parts.length} values`}
            style={{ minHeight: 24, fontSize: "var(--pnv-fs-11)" }}
          >
            {hidden > 0 ? `… ${foldButtonText(parts.length, false)}` : foldButtonText(parts.length, true)}
          </Button>
        </>
      )}
    </span>
  );
}

/** The current trial's chip: "● Timestep 3 of 4 in this trial". */
export function StepChip({ text, testId }: { text: string; testId?: string }) {
  return (
    <span data-testid={testId} style={{ color: "var(--pnv-selection-text)", fontSize: "var(--pnv-fs-11)", fontWeight: 600 }}>
      ● {text}
    </span>
  );
}

const TH: CSSProperties = {
  textAlign: "left",
  padding: "3px 6px",
  fontWeight: 600,
  color: "var(--pnv-text-body)",
  whiteSpace: "nowrap",
};

/**
 * #611 B: one row per trial and one column per node, the role color along
 * each column's top and the port names under each node's name. A row opens
 * its trial's card beneath it. Inputs and outputs are columns to begin
 * with; Columns adds the internal nodes (and any others).
 */
export function ResultsGrid({
  trials,
  columns,
  cell,
  colorOf,
  activeTrial,
  stepText,
  foldAfter,
  trialTime,
  renderCard,
}: {
  trials: { trial: number }[];
  columns: GridColumn[];
  /** The value of one column's port in one trial (by position). */
  cell: (col: GridColumn, trialPos: number, port: number) => unknown;
  colorOf: (col: GridColumn) => string;
  activeTrial: number | null;
  stepText: string | null;
  foldAfter: number;
  trialTime?: (trialPos: number) => string | null;
  renderCard: (trialPos: number) => ReactNode;
}) {
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [opened, setOpened] = useState<Set<number>>(new Set());
  const [choosing, setChoosing] = useState(false);
  const shown = useMemo(() => shownColumns(columns, added, hidden), [columns, added, hidden]);
  const given = shown.filter((c) => c.section === "given");
  const after = shown.filter((c) => c.section === "after");
  const span = (cols: GridColumn[]) => cols.reduce((n, c) => n + c.ports.length, 0);
  const totalCols = 1 + span(shown);
  const extra = columns.filter((c) => !c.byDefault).length;

  const toggleColumn = (c: GridColumn, on: boolean) => {
    const flip = (set: Set<string>, add: boolean) => {
      const next = new Set(set);
      if (add) next.add(c.key);
      else next.delete(c.key);
      return next;
    };
    if (c.byDefault) setHidden((h) => flip(h, !on));
    else setAdded((a) => flip(a, on));
  };

  return (
    <div data-testid="run-results-grid">
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
        <Button
          kind="small"
          size="tall"
          data-testid="run-grid-columns"
          // It opens the column list: the ▾ rule (#936).
          aria-haspopup="dialog"
          aria-expanded={choosing}
          onClick={() => setChoosing((o) => !o)}
          data-tip="Choose which nodes are columns"
          style={{ minHeight: 24 }}
        >
          Columns ▾
        </Button>
        <span style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-secondary)" }}>
          {extra > 0 && added.size === 0
            ? `Inputs and outputs. ${extra} internal ${extra === 1 ? "node is" : "nodes are"} under Columns.`
            : `${shown.length} of ${columns.length} columns`}
        </span>
      </div>
      {choosing && (
        <fieldset
          data-testid="run-grid-columns-list"
          style={{ border: "1px solid var(--pnv-border-faint)", borderRadius: 4, padding: "4px 8px", margin: "0 0 6px", fontSize: "var(--pnv-fs-11)" }}
        >
          <legend style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-secondary)" }}>Columns</legend>
          {columns.map((c) => {
            const on = shown.includes(c);
            return (
              <label key={c.key} style={{ display: "flex", alignItems: "center", gap: 6, minHeight: 24 }}>
                <input type="checkbox" data-testid={`run-grid-column-${c.key}`} checked={on} onChange={(e) => toggleColumn(c, e.target.checked)} />
                <RoleSquare color={colorOf(c)} role={c.role} />
                <span>{c.node}</span>
                <span style={{ color: "var(--pnv-text-secondary)" }}>
                  {c.section === "given" ? "input given" : c.role}
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
      <div style={{ overflowX: "auto" }}>
        <table style={{ borderCollapse: "collapse", fontSize: "var(--pnv-fs-11)", width: "100%" }}>
          <thead>
            <tr>
              <th style={TH} rowSpan={3}>
                Trial
              </th>
              {given.length > 0 && (
                <th style={{ ...TH, color: "var(--pnv-text-secondary)", fontWeight: 500 }} colSpan={span(given)}>
                  Inputs given
                </th>
              )}
              {after.length > 0 && (
                <th style={{ ...TH, color: "var(--pnv-text-secondary)", fontWeight: 500, borderLeft: given.length ? "1px solid var(--pnv-border-light)" : undefined }} colSpan={span(after)}>
                  Values after the trial
                </th>
              )}
            </tr>
            <tr>
              {shown.map((c, i) => (
                <th
                  key={c.key}
                  data-testid="run-grid-node-header"
                  data-node={c.node}
                  data-role={c.role}
                  colSpan={c.ports.length}
                  style={{
                    ...TH,
                    borderTop: `4px solid ${colorOf(c)}`,
                    borderLeft: i > 0 && c.section === "after" && shown[i - 1].section === "given" ? "1px solid var(--pnv-border-light)" : undefined,
                  }}
                >
                  <span className="pnv-sr-only">{c.role}: </span>
                  {c.node}
                </th>
              ))}
            </tr>
            <tr>
              {shown.flatMap((c) =>
                c.ports.map((p, pi) => (
                  <th
                    key={`${c.key}|${pi}`}
                    data-testid="run-grid-port-header"
                    style={{ ...TH, fontWeight: 400, color: "var(--pnv-text-secondary)", borderBottom: "1px solid var(--pnv-border-light)" }}
                  >
                    {p}
                  </th>
                )),
              )}
            </tr>
          </thead>
          <tbody>
            {trials.map((t, pos) => {
              const open = opened.has(pos);
              const current = activeTrial === pos;
              const time = trialTime?.(pos);
              return (
                <Fragment key={t.trial}>
                  <tr
                    data-testid={`run-grid-row-${pos + 1}`}
                    aria-current={current ? "true" : undefined}
                    style={{
                      background: current ? "var(--pnv-selection-fill)" : undefined,
                      borderBottom: "1px solid var(--pnv-border-faint)",
                    }}
                  >
                    <td style={{ padding: "2px 6px", whiteSpace: "nowrap", verticalAlign: "top" }}>
                      <Button
                        kind="link"
                        data-testid={`run-grid-open-${pos + 1}`}
                        aria-expanded={open}
                        onClick={() =>
                          setOpened((o) => {
                            const next = new Set(o);
                            if (open) next.delete(pos);
                            else next.add(pos);
                            return next;
                          })
                        }
                        data-tip={open ? `Close trial ${t.trial + 1}'s card` : `Open trial ${t.trial + 1}'s card`}
                        style={{ minHeight: 24, fontWeight: 600 }}
                      >
                        <DisclosureArrow open={open} small />
                        Trial {t.trial + 1}
                      </Button>
                      {time && <span style={{ color: "var(--pnv-text-secondary)" }}> · {time}</span>}
                      {current && stepText && (
                        <div>
                          <StepChip text={stepText} testId={`run-grid-step-${pos + 1}`} />
                        </div>
                      )}
                    </td>
                    {shown.flatMap((c) =>
                      c.ports.map((_, pi) => (
                        <td
                          key={`${c.key}|${pi}`}
                          data-testid="run-grid-cell"
                          style={{ padding: "2px 6px", fontFamily: "var(--pnv-font-mono)", verticalAlign: "top", color: "var(--pnv-text-body)" }}
                        >
                          {gridCellText(cell(c, pos, pi), foldAfter)}
                        </td>
                      )),
                    )}
                  </tr>
                  {open && (
                    <tr data-testid={`run-grid-card-${pos + 1}`}>
                      <td colSpan={totalCols} style={{ padding: "4px 0 8px" }} onClick={stop}>
                        {renderCard(pos)}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
