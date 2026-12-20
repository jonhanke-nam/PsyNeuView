/**
 * A node's logged values across a run's trials, as one series per element of
 * each port, for the results chart and a node's trajectory (#514, #615).
 *
 * A logged value is usually `[[x, y]]` (one port, one row), sometimes `[x, y]`
 * or a bare number, and for a node with several ports one row per port:
 * Stroop's DDM logs `[[decision_variable], [response_time]]`. Every port is
 * kept (#615: the response time used to be dropped with everything after the
 * first port).
 *
 * A trial can also have no value at all: the backend sends `null` for it (a
 * log entry from a context the run never executed in). That trial has no
 * point: `null` in the series, never a made-up 0, and never a crash (the chart
 * used to read `null[0]` and take the page down).
 */

/** Flatten a port's value to its numbers' places: `[[1, 2]]` and `[1, 2]` are both two elements. */
function flatElements(value: unknown): unknown[] {
  if (!Array.isArray(value)) return [value];
  return value.flatMap((v) => (Array.isArray(v) ? flatElements(v) : [v]));
}

/**
 * One trial's value as one row of elements per port, or null when it has none.
 * `[[x, y]]`, `[x, y]` and a bare number are one port; `[[a], [b, c]]` is two.
 */
export function trialPorts(value: unknown): unknown[][] | null {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value)) return [[value]];
  if (value.length > 1 && value.every((v) => Array.isArray(v))) return value.map(flatElements);
  return [flatElements(value)];
}

/** Where one series sits in a node's value: which port, and which element of it. */
export interface SeriesPlace {
  port: number;
  element: number;
  /** How many elements that port has. */
  width: number;
}

export interface LogSeries {
  /** How many series (the elements of every port, in order). */
  dims: number;
  /** How many ports the value has. */
  ports: number;
  /** One series per element of each port, port by port; null where a trial has no value. */
  series: (number | null)[][];
  /** Each series' port and element, parallel to `series`. */
  places: SeriesPlace[];
  /** How many trials have a value. */
  withValues: number;
}

function toNumber(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isNaN(n) && typeof v !== "number" ? null : n;
}

/** The series of a node's logged values, or null when no trial has one. */
export function logSeries(values: readonly unknown[] | null | undefined): LogSeries | null {
  const rows = (values ?? []).map(trialPorts);
  const present = rows.filter((r): r is unknown[][] => r !== null);
  if (present.length === 0) return null;
  // The shape: the most ports any trial has, and each port's widest row.
  const widths: number[] = [];
  for (const r of present) r.forEach((port, p) => (widths[p] = Math.max(widths[p] ?? 0, port.length, 1)));
  const places: SeriesPlace[] = widths.flatMap((width, port) =>
    Array.from({ length: width }, (_, element) => ({ port, element, width })),
  );
  const series = places.map(({ port, element }) =>
    rows.map((row) => (row === null ? null : toNumber(row[port]?.[element]))),
  );
  return { dims: places.length, ports: widths.length, series, places, withValues: present.length };
}
