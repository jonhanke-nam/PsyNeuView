/**
 * Where one group of toolbar controls ends and the next begins (#607): about
 * 12 px of space, or a thin line in that space when Settings ▸ Appearance ▸
 * Toolbar ▸ Between groups says Lines. Used by the main toolbar and the graph
 * toolbar alike; `rowGap` is the toolbar's own flex gap.
 */

import { groupGapStyle, useToolbarGroupsStore } from "@/stores/toolbarGroupsStore";

export function ToolbarGroupGap({ rowGap }: { rowGap: number }) {
  const between = useToolbarGroupsStore((s) => s.between);
  return <span aria-hidden="true" data-testid="toolbar-group-gap" data-between={between} style={groupGapStyle(between, rowGap)} />;
}
