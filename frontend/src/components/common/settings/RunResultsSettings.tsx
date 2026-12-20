/**
 * Settings ▸ Appearance ▸ Run results (#611): how a run's results read in the
 * Execution tab.
 *
 * - Show results as: Cards (default), one card per trial; or Grid, one row per
 *   trial and one column per node, each row opening its card.
 * - Fold values after: how many values a long vector shows before "show all".
 */

import { useEffect, useState } from "react";
import {
  DEFAULT_RUN_RESULTS_VIEW,
  RUN_RESULTS_VIEWS,
  isRunResultsView,
  toFoldAfter,
  useRunResultsView,
} from "@/stores/runResultsViewStore";
import { DEFAULT_FOLD_AFTER, FOLD_AFTER_RANGE } from "@/utils/runResultsView";
import { SettingLabel, mutedStyle, selectStyle } from "./shared";

export function RunResultsViewRow() {
  const view = useRunResultsView((s) => s.view);
  const setView = useRunResultsView((s) => s.setView);
  return (
    <div style={{ fontSize: "var(--pnv-fs-13)" }}>
      <SettingLabel title="Show results as" htmlFor="setting-run-results-view">
        Cards show one card per trial: the inputs given, then every node&rsquo;s value after the
        trial, in the order they ran. Grid shows one row per trial and one column per node, with
        each node&rsquo;s port names; a row opens its trial&rsquo;s card. Inputs and outputs are
        columns to begin with, and Columns adds the internal nodes. In Grid, the grid also takes
        the place of the Results table.
      </SettingLabel>
      <select
        id="setting-run-results-view"
        data-testid="setting-run-results-view"
        value={view}
        onChange={(e) => {
          if (isRunResultsView(e.target.value)) setView(e.target.value);
        }}
        style={selectStyle}
      >
        {RUN_RESULTS_VIEWS.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
            {o.id === DEFAULT_RUN_RESULTS_VIEW ? " (default)" : ""}
          </option>
        ))}
      </select>
    </div>
  );
}

export function RunResultsFoldRow() {
  const foldAfter = useRunResultsView((s) => s.foldAfter);
  const setFoldAfter = useRunResultsView((s) => s.setFoldAfter);
  // What is typed stays as typed until it is a number in range; leaving the
  // box puts it back inside the range.
  const [draft, setDraft] = useState(String(foldAfter));
  useEffect(() => setDraft(String(foldAfter)), [foldAfter]);
  return (
    <div style={{ fontSize: "var(--pnv-fs-13)" }}>
      <SettingLabel title="Fold values after" htmlFor="setting-run-results-fold-after">
        A node whose value is a longer list of numbers shows this many, then &ldquo;show all&rdquo;
        to see the rest. {FOLD_AFTER_RANGE.min} to {FOLD_AFTER_RANGE.max}.
      </SettingLabel>
      <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <input
          id="setting-run-results-fold-after"
          data-testid="setting-run-results-fold-after"
          type="number"
          min={FOLD_AFTER_RANGE.min}
          max={FOLD_AFTER_RANGE.max}
          step={FOLD_AFTER_RANGE.step}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            const n = Number(e.target.value);
            if (e.target.value !== "" && Number.isInteger(n) && n >= FOLD_AFTER_RANGE.min && n <= FOLD_AFTER_RANGE.max) setFoldAfter(n);
          }}
          onBlur={() => {
            const n = toFoldAfter(draft);
            if (n == null) setDraft(String(foldAfter));
            else {
              setFoldAfter(n);
              setDraft(String(n));
            }
          }}
          style={{ ...selectStyle, width: 64 }}
        />
        <span style={mutedStyle}>values (default {DEFAULT_FOLD_AFTER})</span>
      </span>
    </div>
  );
}
