/**
 * The bar above the graph canvas (#607):
 *
 *   [Automatic ▾ │ Custom ▾]   Show ▾   Nodes ▾  Lines ▾  Colors ▾
 *
 * Where the nodes go comes first (LayoutSwitch), then what is in the graph
 * (Show ▾), then how it looks (Nodes ▾, Lines ▾, Colors ▾; GraphViewMenus).
 * The groups are set apart by about 12 px of space, or by thin lines when
 * Settings ▸ Appearance ▸ Toolbar ▸ Between groups says so
 * (docs/ui-style-conventions.md, "Toolbar groups"). The Components panel has
 * no button here (#608 decision 2): its edge tab, ⌘4 and View ▸ Panels open
 * and fold it. Shown only while a model is open.
 */

import { useEffect } from "react";
import { useModelStore } from "@/stores/modelStore";
import { ToolbarGroupGap } from "@/components/common/ToolbarGroupGap";
import { LayoutSwitch } from "./LayoutSwitch";
import { ColorsMenu, LinesMenu, NodesMenu, ShowMenu } from "./GraphViewMenus";
import { noticeDeveloperStylesOnce } from "@/utils/developerStylesNotice";
import { noticeStandardOnce } from "@/utils/layoutStandardNotice";

/** The bar's own gap between controls in a group. */
const ROW_GAP = 4;

export function GraphToolbar() {
  const filePath = useModelStore((s) => s.filePath);
  useEffect(() => {
    if (!filePath) return;
    noticeDeveloperStylesOnce();
    noticeStandardOnce();
  }, [filePath]);
  if (!filePath) return null;

  return (
    <div
      role="toolbar"
      aria-label="Graph toolbar"
      data-testid="graph-toolbar"
      style={{
        padding: "4px 12px",
        borderBottom: "1px solid var(--pnv-border-faint)",
        background: "var(--pnv-surface-muted)",
        display: "flex",
        gap: ROW_GAP,
        flexWrap: "wrap",
        alignItems: "center",
      }}
    >
      <LayoutSwitch />
      <ToolbarGroupGap rowGap={ROW_GAP} />
      <ShowMenu />
      <ToolbarGroupGap rowGap={ROW_GAP} />
      <NodesMenu />
      <LinesMenu />
      <ColorsMenu />
    </div>
  );
}
