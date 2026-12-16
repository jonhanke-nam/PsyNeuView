/**
 * What an automatic report may hold, and never holds (#796): the same two
 * lists in the question and in Settings, from the backend's one fixed list.
 */
import type { ReportList } from "@/stores/automaticReportsStore";

export function AutomaticReportsList({ list }: { list: ReportList }) {
  const column = (title: string, lines: string[], testId: string) => (
    <div style={{ flex: "1 1 200px", minWidth: 0 }}>
      <div style={{ fontWeight: 600, color: "var(--pnv-text-secondary)" }}>{title}</div>
      <ul data-testid={testId} style={{ margin: "4px 0 0", paddingLeft: 16 }}>
        {lines.map((line) => (
          <li key={line} style={{ marginBottom: 3 }}>{line}</li>
        ))}
      </ul>
    </div>
  );
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 16, fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-muted)", lineHeight: 1.4 }}>
      {column("A report would hold", list.groups.map((g) => g.says), "automatic-reports-holds")}
      {column("Never", list.never, "automatic-reports-never")}
    </div>
  );
}
