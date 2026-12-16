/**
 * Settings ▸ Developer ▸ Automatic problem reports (#796).
 *
 * Off by default. Nothing can be sent yet, so it is here, shown only in
 * developer mode, and says so; it moves to Problem reports, for everyone,
 * when sending exists and has been asked about.
 */
import { useEffect } from "react";
import { useAutomaticReportsShown, useAutomaticReportsStore } from "@/stores/automaticReportsStore";
import { AutomaticReportsList } from "../AutomaticReportsList";
import { Button } from "../Button";
import { DeveloperBadge } from "../DeveloperBadge";
import { Group, SettingLabel, errorStyle, mutedStyle } from "./shared";

export function AutomaticReportsSetting() {
  const { status, error, saving, load, setOn, newId, setLookOpen } = useAutomaticReportsStore();
  const shown = useAutomaticReportsShown();
  useEffect(() => void load(), [load]);
  if (!shown || !status) return null;
  return (
    <Group id="automatic-reports" title="Automatic problem reports" badge={<DeveloperBadge />}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <input
          id="automatic-reports-toggle"
          data-testid="setting-automatic-reports"
          type="checkbox"
          checked={status.on}
          disabled={saving}
          onChange={(e) => void setOn(e.target.checked)}
          style={{ marginTop: 3 }}
        />
        <SettingLabel title="Help fix problems automatically (being built: nothing is sent yet)" htmlFor="automatic-reports-toggle">
          <p style={{ margin: 0 }}>
            Puts a report together about crashes, errors and memory, for you to look at. PsyNeuView can't send it: it
            stays on this computer, and you'll be asked again before any report is sent. Off by default.
          </p>
        </SettingLabel>
      </div>
      <div style={{ margin: "10px 0 10px 23px", maxWidth: 600 }}>
        <AutomaticReportsList list={status.list} />
      </div>
      <div style={{ marginLeft: 23 }}>
        <Button kind="small" data-testid="automatic-reports-see" onClick={() => setLookOpen(true)}>
          See what would be sent…
        </Button>
        {status.on && status.id && (
          <div style={{ ...mutedStyle, marginTop: 8, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span>
              Random ID: <code data-testid="automatic-reports-id" style={{ fontFamily: "var(--pnv-font-mono)" }}>{status.id}</code>
            </span>
            <Button
              kind="small"
              data-testid="automatic-reports-new-id"
              disabled={saving}
              data-tip="Use a new random ID, so later reports can't be joined to earlier ones. Turning this off forgets it."
              onClick={() => void newId()}
            >
              New ID
            </Button>
          </div>
        )}
        {error && <div style={{ ...errorStyle, marginTop: 6 }}>{error}</div>}
      </div>
    </Group>
  );
}
