/**
 * The colors of the graph: each node role's and each kind of line's, as
 * show_graph's show_graph_attributes customizes them.
 *
 * The body of the graph toolbar's Colors ▾ (#607). It was Graph Style ▾
 * (#863), and before that the lower panel's Style tab; the arrowheads and
 * the gap between lines moved to Lines ▾, and the links to Settings with
 * them, so this holds colors only.
 */

import { useState } from "react";
import { useGraphSettings } from "@/stores/graphSettingsStore";
import { ROLE_TOKENS } from "@/constants/pnlTypes";
import { paletteHex } from "@/utils/paletteColor";

/** The roles a color can be chosen for here, in this order. */
const STYLED_ROLES = ["INPUT", "OUTPUT", "SINGLETON", "PROBE", "CONTROL", "CONTROLLER", "LEARNING", "INTERNAL"];

/** The projection types a color can be chosen for, and the token each starts from. */
const STYLED_EDGES: Record<string, `--pnv-${string}`> = {
  MappingProjection: "--pnv-projection-mapping",
  ControlProjection: "--pnv-projection-control",
  LearningProjection: "--pnv-projection-learning",
};

/**
 * The color pickers start from the palette (#1302): a colour input takes
 * only a six-digit hex, so each role's and projection's token is read back
 * as one. Built when the panel needs it, once the stylesheet has loaded.
 */
function defaultRoleColors(): Record<string, string> {
  return Object.fromEntries(STYLED_ROLES.map((role) => [role, paletteHex(ROLE_TOKENS[role]) ?? ""]));
}

function defaultEdgeColors(): Record<string, string> {
  return Object.fromEntries(Object.entries(STYLED_EDGES).map(([type, token]) => [type, paletteHex(token) ?? ""]));
}

export function GraphStylePanel() {
  const [roleColors, setRoleColors] = useState<Record<string, string>>(
    () => useGraphSettings.getState().customRoleColors || defaultRoleColors()
  );
  const [edgeColors, setEdgeColors] = useState<Record<string, string>>(
    () => useGraphSettings.getState().customEdgeColors || defaultEdgeColors()
  );

  const apply = () => {
    useGraphSettings.getState().setCustomRoleColors({ ...roleColors });
    useGraphSettings.getState().setCustomEdgeColors({ ...edgeColors });
  };

  const reset = () => {
    setRoleColors(defaultRoleColors());
    setEdgeColors(defaultEdgeColors());
    useGraphSettings.getState().setCustomRoleColors(null);
    useGraphSettings.getState().setCustomEdgeColors(null);
  };

  return (
    <div style={{ padding: "8px 0 0", fontSize: "var(--pnv-fs-12)" }}>
      <div style={{ fontWeight: 600, color: "var(--pnv-text-body)", marginBottom: 8, borderBottom: "1px solid var(--pnv-border-faint)", paddingBottom: 4 }}>
        Node colors, by role
      </div>
      {Object.entries(roleColors).map(([role, color]) => (
        <div key={role} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
          <input
            type="color"
            data-testid={`style-role-color-${role}`}
            value={color}
            onChange={(e) => setRoleColors((prev) => ({ ...prev, [role]: e.target.value }))}
            style={{ width: 24, height: 20, border: "1px solid var(--pnv-border-light)", borderRadius: 3, cursor: "pointer" }}
          />
          <span style={{ fontFamily: "var(--pnv-font-mono)", fontSize: "var(--pnv-fs-11)", minWidth: 100 }}>{role}</span>
        </div>
      ))}

      <div style={{ fontWeight: 600, color: "var(--pnv-text-body)", marginBottom: 8, marginTop: 12, borderBottom: "1px solid var(--pnv-border-faint)", paddingBottom: 4 }}>
        Line colors
      </div>
      {Object.entries(edgeColors).map(([type, color]) => (
        <div key={type} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
          <input
            type="color"
            data-testid={`style-edge-color-${type}`}
            value={color}
            onChange={(e) => setEdgeColors((prev) => ({ ...prev, [type]: e.target.value }))}
            style={{ width: 24, height: 20, border: "1px solid var(--pnv-border-light)", borderRadius: 3, cursor: "pointer" }}
          />
          <span style={{ fontFamily: "var(--pnv-font-mono)", fontSize: "var(--pnv-fs-11)", minWidth: 140 }}>{type.replace("Projection", "")}</span>
        </div>
      ))}

      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        {/* Not Button kinds: 12px text on 4×14 padding, a size no kind has. */}
        <button onClick={apply} style={btnStyle} data-testid="style-apply">Apply</button>
        <button onClick={reset} data-testid="style-reset" style={{ ...btnStyle, background: "var(--pnv-surface-sunken)", color: "var(--pnv-text-secondary)" }}>Reset</button>
      </div>
    </div>
  );
}

const btnStyle: React.CSSProperties = {
  padding: "4px 14px",
  fontSize: "var(--pnv-fs-12)",
  border: "1px solid var(--pnv-border-light)",
  borderRadius: 4,
  background: "var(--pnv-primary-tint)",
  color: "var(--pnv-primary)",
  cursor: "pointer",
  fontWeight: 500,
};
