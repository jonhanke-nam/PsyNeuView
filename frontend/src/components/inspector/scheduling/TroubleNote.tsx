/**
 * What is certain to go wrong (#799), with its sign: red, the model can't
 * finish; yellow, a node never runs. What happens, why, and what would fix it
 * (utils/scheduleWhy.ts).
 */
import type { ReactNode } from "react";
import { ScheduleSign } from "@/components/common/ScheduleSign";
import type { Trouble } from "@/utils/scheduleWhy";
import { Fixes } from "./Fixes";
import type { Px } from "./parts";

interface Props {
  trouble: Trouble;
  testId?: string;
  fontPx: Px;
  /** In a question, before anything is written, there is nothing to fix yet. */
  fixes?: boolean;
  alert?: boolean;
  /** More, at the end. */
  children?: ReactNode;
}

export function TroubleNote({ trouble, testId, fontPx: s, fixes = true, alert = false, children }: Props) {
  const red = trouble.level === "error";
  const { head, intro, causes, schedule } = trouble;
  return (
    <div
      role={alert ? "alert" : undefined} data-testid={testId} data-level={trouble.level}
      style={{
        display: "flex", gap: 6, alignItems: "flex-start", fontSize: s(12), lineHeight: 1.5, borderRadius: 4, padding: "6px 8px", margin: "4px 0 8px",
        color: "var(--pnv-text-body)", background: red ? "var(--pnv-danger-tint)" : "var(--pnv-warning-tint)",
        border: `1px solid ${red ? "var(--pnv-danger-border)" : "var(--pnv-warning-border)"}`,
      }}
    >
      <ScheduleSign kind={trouble.level} size={16} style={{ flexShrink: 0, marginTop: 1 }} />
      <div style={{ minWidth: 0 }}>
        <div data-testid="trouble-head" style={{ fontWeight: 600, color: red ? "var(--pnv-danger)" : "var(--pnv-warning-text-on-tint)" }}>{head}</div>
        {intro && <div>{intro}</div>}
        {causes.map((c, i) => (
          <div key={c.owner ?? i} data-testid="trouble-cause" style={{ marginTop: i > 0 ? 4 : 0 }}>
            {c.head && c.head !== head && <strong>{c.head} </strong>}{c.why}
            {fixes && <Fixes schedule={schedule} fixes={c.fixes} about={c.owner} />}
          </div>
        ))}
        {children}
      </div>
    </div>
  );
}
