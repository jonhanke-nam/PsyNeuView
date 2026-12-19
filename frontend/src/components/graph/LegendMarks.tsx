/**
 * The Legend's "Colors and marks" section (#609 decision 4, B6).
 *
 * The Legend used to appear only for something unusual (an odd shape, a
 * projection to itself, a scheduling arrow), so a plain model like Stroop had
 * nothing on screen to explain what a new user meets first: the role colours
 * (green inputs, red outputs), the "1/5" run badges, the blue ring on the
 * nodes running now, and the value pill. This section explains them on every
 * model; the unusual shapes and arrows follow it when the model has them.
 */

import { roleColorFor, roleNameFor } from "@/constants/pnlTypes";

export interface LegendRole {
  /** The role in plain words, as roleNameFor gives it: "input", "output", … */
  name: string;
  color: string;
}

/** The order the roles are listed in: inputs first, outputs next, the rest after. */
const ROLE_ORDER = ["input", "output", "input and output"];

/**
 * The role colours the open model's nodes are drawn in, each once, inputs and
 * outputs first. `custom` is the user's Graph ▸ Style colours, when set.
 */
export function legendRoles(
  nodes: { type?: string; data?: unknown }[],
  custom?: Record<string, string> | null,
): LegendRole[] {
  const seen = new Map<string, string>();
  for (const n of nodes) {
    if (n.type !== "mechanismNode") continue;
    const roles = (n.data as { roles?: string[] } | undefined)?.roles;
    const name = roleNameFor(roles);
    if (!seen.has(name)) seen.set(name, roleColorFor(roles, custom));
  }
  const rank = (name: string) => {
    const i = ROLE_ORDER.indexOf(name);
    return i === -1 ? ROLE_ORDER.length : i;
  };
  return [...seen.entries()]
    .map(([name, color]) => ({ name, color }))
    .sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
}

/** What each mark row says, and its tooltip. Tested in LegendMarks.test.ts. */
export const MARK_ROWS = {
  badge: {
    label: "runs so far, of all its runs",
    tip: "After a run, how many times the node has run so far, of all its runs. Blue on the nodes running at this timestep.",
  },
  ring: {
    label: "running at this timestep",
    tip: "While you step through a run, the nodes running at this timestep have a blue ring.",
  },
  pill: {
    label: "its value at this timestep",
    tip: "The value of the node running now, under it. Hover it for the whole value.",
  },
} as const;

const rowStyle: React.CSSProperties = { display: "flex", alignItems: "center", gap: 8, padding: "3px 0" };
const wordsStyle: React.CSSProperties = { fontSize: "var(--pnv-fs-10)", color: "var(--pnv-node-text-detail)", whiteSpace: "nowrap" };

function Oval({ stroke, fill, width = 2 }: { stroke: string; fill?: string; width?: number }) {
  return (
    <svg width={28} height={14} style={{ flexShrink: 0 }}>
      <ellipse cx={14} cy={7} rx={12} ry={5.5} style={{ stroke, fill: fill ?? "none" }} strokeWidth={width} />
    </svg>
  );
}

export function LegendMarks({ roles }: { roles: LegendRole[] }) {
  return (
    <div data-testid="legend-marks">
      <div style={{ fontSize: "var(--pnv-fs-10)", fontWeight: 700, color: "var(--pnv-text-muted)", padding: "0 0 2px" }}>
        Colors and marks
      </div>
      {roles.map((r) => (
        <div
          key={r.name}
          data-testid={`legend-role-${r.name.replace(/ /g, "-")}`}
          data-tip={`Outlined in this color: ${r.name} nodes (the colors show_graph uses)`}
          style={rowStyle}
        >
          <Oval stroke={r.color} />
          <span style={wordsStyle}>{r.name}</span>
        </div>
      ))}
      <div data-testid="legend-run-badge" data-tip={MARK_ROWS.badge.tip} style={rowStyle}>
        <span
          style={{
            width: 28,
            flexShrink: 0,
            textAlign: "center",
            fontSize: "var(--pnv-fs-10)",
            fontWeight: 700,
            fontFamily: "var(--pnv-font-mono)",
            color: "var(--pnv-on-primary)",
            background: "var(--pnv-count-badge)",
            borderRadius: 8,
            lineHeight: "14px",
          }}
        >
          1/5
        </span>
        <span style={wordsStyle}>{MARK_ROWS.badge.label}</span>
      </div>
      <div data-testid="legend-step-ring" data-tip={MARK_ROWS.ring.tip} style={rowStyle}>
        <Oval stroke="var(--pnv-step-active-ring)" fill="var(--pnv-step-active-fill)" width={2.5} />
        <span style={wordsStyle}>{MARK_ROWS.ring.label}</span>
      </div>
      <div data-testid="legend-value-pill" data-tip={MARK_ROWS.pill.tip} style={rowStyle}>
        <span
          style={{
            width: 28,
            flexShrink: 0,
            boxSizing: "border-box",
            textAlign: "center",
            fontSize: "var(--pnv-fs-10)",
            fontFamily: "var(--pnv-font-mono)",
            color: "var(--pnv-step-active-text)",
            background: "var(--pnv-step-active-fill)",
            border: "1px solid var(--pnv-step-active-ring)",
            borderRadius: 3,
            lineHeight: "12px",
          }}
        >
          0.9
        </span>
        <span style={wordsStyle}>{MARK_ROWS.pill.label}</span>
      </div>
    </div>
  );
}
