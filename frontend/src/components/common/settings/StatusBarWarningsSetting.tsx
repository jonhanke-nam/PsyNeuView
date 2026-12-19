/**
 * Settings ▸ Appearance ▸ Status bar ▸ Warnings (#605): how the bar under
 * the toolbar shows how many warnings the model has. "⚠ 1" by default, or
 * "⚠ 1 warning" with words.
 */

import { useStatusBarWarningsStore } from "@/stores/statusBarWarningsStore";
import { DEFAULT_WARNING_BADGE_STYLE, WARNING_BADGE_STYLES, isWarningBadgeStyle } from "@/utils/statusBar";
import { SettingLabel, selectStyle } from "./shared";

export function StatusBarWarningsRow() {
  const style = useStatusBarWarningsStore((s) => s.style);
  const setStyle = useStatusBarWarningsStore((s) => s.setStyle);
  return (
    <div style={{ fontSize: "var(--pnv-fs-13)" }}>
      <SettingLabel title="Warnings" htmlFor="setting-status-bar-warnings">
        How the bar under the toolbar shows a model&rsquo;s warnings: a yellow ⚠ with how many there
        are, or that and the word. Click it to see them.
      </SettingLabel>
      <select
        id="setting-status-bar-warnings"
        data-testid="setting-status-bar-warnings"
        value={style}
        onChange={(e) => isWarningBadgeStyle(e.target.value) && setStyle(e.target.value)}
        style={selectStyle}
      >
        {WARNING_BADGE_STYLES.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
            {o.id === DEFAULT_WARNING_BADGE_STYLE ? " (default)" : ""}
          </option>
        ))}
      </select>
    </div>
  );
}
