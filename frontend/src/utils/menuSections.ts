/**
 * How a Components tree level is laid out, in the open panel and in the
 * strip's folding trees alike (#706), so the two can't drift.
 *
 * The owner's decisions after trying the tree (2026-12-09, on #706):
 * - Every group is a ▸ fold. Small groups are no longer shown in place under
 *   a heading (#695's in-place rule is gone).
 * - A group whose only content is one subgroup merges with it into one row,
 *   "Modulatory › Control", which folds to that subgroup's components.
 * - No Common section and no "Groups" heading.
 * - #707: a level lists its plain components first (the family's base
 *   first), then its groups, each in PsyNeuLink's order.
 * - Recent is a setting, off by default (recentItems below).
 *
 * The grouping itself is PsyNeuLink's (#665): this only decides how a level of
 * that tree is shown.
 */
import type { TaxonomyNode } from "@/constants/pnlTypes";

/** A ▸ fold row: `node` is the group whose contents it folds over. */
export interface TreeGroup {
  /** The fold's id, for its remembered state: the innermost group's. */
  id: string;
  /** "Control", or "Modulatory › Control" for a merged chain. */
  label: string;
  node: TaxonomyNode;
}

export interface TreeLevel {
  /** The level's own components, the family's base first. */
  items: TaxonomyNode[];
  /** The base component's id, when the level has one. */
  baseId?: string;
  /** Its subgroups, below the components (#707). */
  groups: TreeGroup[];
}

export const isLeaf = (n: TaxonomyNode): boolean => !!n.def && !n.children;

/** How many components a group holds, all the way down. */
export function countLeaves(node: TaxonomyNode): number {
  if (isLeaf(node)) return 1;
  return node.children?.reduce((sum, child) => sum + countLeaves(child), 0) ?? 0;
}

/** A group's children, the family's base component first. */
export function baseFirst(node: TaxonomyNode): TaxonomyNode[] {
  const kids = node.children ?? [];
  const base = node.defaultLeafId ? kids.find((c) => c.id === node.defaultLeafId && isLeaf(c)) : undefined;
  return base ? [base, ...kids.filter((c) => c !== base)] : kids;
}

/**
 * A group as one fold row: a group holding only one subgroup (and no
 * components of its own) merges with it, its name passed down.
 */
export function mergedGroup(group: TaxonomyNode): TreeGroup {
  let node = group;
  let label = group.label;
  for (;;) {
    const kids = node.children ?? [];
    if (kids.length !== 1 || isLeaf(kids[0])) break;
    node = kids[0];
    label = `${label} › ${node.label}`;
  }
  return { id: node.id, label, node };
}

/** One level of the tree: components first, then each subgroup as a fold. */
export function treeLevel(node: TaxonomyNode): TreeLevel {
  const kids = baseFirst(node);
  const items = kids.filter(isLeaf);
  const baseId = node.defaultLeafId && items.some((l) => l.id === node.defaultLeafId) ? node.defaultLeafId : undefined;
  const groups = kids.filter((k) => !isLeaf(k)).map(mergedGroup);
  return { items, ...(baseId ? { baseId } : {}), groups };
}

/** Recently used components kept, at most (the "How many to keep" choices). */
export const RECENT_MAX = 10;
export const RECENT_MIN = 1;
export const RECENT_DEFAULT = 3;

/**
 * The Recent rows for one category (newest first, up to `count`), with ids
 * of their own so they never clash with the same component in its fold.
 */
export function recentItems(category: TaxonomyNode, recent: string[], count: number): TaxonomyNode[] {
  const leaves = new Map<string, TaxonomyNode>();
  const collect = (n: TaxonomyNode) => {
    if (isLeaf(n)) leaves.set(n.def!.type, n);
    else n.children?.forEach(collect);
  };
  collect(category);
  return recent
    .filter((t) => leaves.has(t))
    .slice(0, count)
    .map((t) => ({ ...leaves.get(t)!, id: `${category.id}#recent.${t}` }));
}
