/**
 * A node's logged values across a run's trials, as one series per element,
 * for the results chart and a node's trajectory (#514).
 *
 * A logged value is usually `[[x, y]]` (one port, one row), sometimes `[x, y]`
 * or a bare number. A trial can also have no value at all: the backend sends
 * `null` for it (a log entry from a context the run never executed in). That
 * trial has no point: `null` in the series, never a made-up 0, and never a
 * crash (the chart used to read `null[0]` and take the page down).
 */

/** One trial's value as a row of elements, or null when it has none. */
export function trialRow(value: unknown): unknown[] | null {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value)) return [value];
  return Array.isArray(value[0]) ? (value[0] as unknown[]) : value;
}

export interface LogSeries {
  /** Elements per trial, from the first trial that has a value. */
  dims: number;
  /** One series per element; null where a trial has no value. */
  series: (number | null)[][];
  /** How many trials have a value. */
  withValues: number;
}

/** The series of a node's logged values, or null when no trial has one. */
export function logSeries(values: readonly unknown[] | null | undefined): LogSeries | null {
  const rows = (values ?? []).map(trialRow);
  const first = rows.find((r): r is unknown[] => r !== null);
  if (!first) return null;
  const dims = Math.max(first.length, 1);
  const series = Array.from({ length: dims }, (_, dim) =>
    rows.map((row) => {
      if (row === null) return null;
      const v = row[dim];
      if (v === null || v === undefined) return null;
      const n = Number(v);
      return Number.isNaN(n) && typeof v !== "number" ? null : n;
    }),
  );
  return { dims, series, withValues: rows.filter((r) => r !== null).length };
}
