/**
 * #695: how a Components menu level is laid out, in the open panel and in the
 * strip's menus alike.
 *
 * - Every component sits under a heading naming its kind ("Transfer",
 *   "Recurrent"); components and groups never share a level unheaded.
 * - A subgroup of up to INLINE_MAX components is shown in place, as its own
 *   headed section, rather than as another level to open.
 * - Only larger subgroups fold (or open) on their own, and they are listed
 *   together under one "Groups" heading.
 * - #707: plain components come first, foldable groups below them, at every
 *   level: the "Groups" section is always a level's last.
 *
 * The grouping itself is PsyNeuLink's (#665): this only decides how a level of
 * that tree is shown.
 */
import type { TaxonomyNode } from "@/constants/pnlTypes";

/** Subgroups this size or smaller are shown in place as headed sections. */
export const INLINE_MAX = 6;

/** The heading over a level's larger subgroups, each opened in turn. */
export const GROUPS_HEADING = "Groups";

export type MenuSection =
  | {
      kind: "items";
      /** The group the components belong to. */
      id: string;
      heading: string;
      /** Its components, the family's base first. */
      leaves: TaxonomyNode[];
      /** The base component's id, when the group has one. */
      baseId?: string;
    }
  | {
      kind: "groups";
      id: string;
      heading: string;
      /** Subgroups too large to show in place: each opens on its own. */
      groups: TaxonomyNode[];
    };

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
 * The headed sections for one level of the menu: the level's own components
 * first, under its own name, then each small subgroup in place, in
 * PsyNeuLink's order; then (#707) every large subgroup, below all the
 * components, under one "Groups" heading.
 */
export function buildMenuSections(node: TaxonomyNode, inlineMax = INLINE_MAX): MenuSection[] {
  const out: MenuSection[] = [];
  const large: TaxonomyNode[] = [];
  const walk = (n: TaxonomyNode, heading: string) => {
    const kids = baseFirst(n);
    const leaves = kids.filter(isLeaf);
    if (leaves.length > 0) {
      const baseId = n.defaultLeafId && leaves.some((l) => l.id === n.defaultLeafId) ? n.defaultLeafId : undefined;
      out.push({ kind: "items", id: n.id, heading, leaves, ...(baseId ? { baseId } : {}) });
    }
    for (const g of kids) {
      if (isLeaf(g)) continue;
      if (countLeaves(g) <= inlineMax) {
        // A group with nothing of its own ("Modulatory", holding only
        // "Control") passes its name down, so the heading still says where
        // its components sit in PsyNeuLink.
        const prefix = n !== node && leaves.length === 0 ? `${heading} › ` : "";
        walk(g, `${prefix}${g.label}`);
        continue;
      }
      large.push(g);
    }
  };
  walk(node, node.label);
  // #707: the groups go below every component of the level.
  if (large.length) out.push({ kind: "groups", id: `${node.id}#groups`, heading: GROUPS_HEADING, groups: large });
  return out;
}

/**
 * #696: each category's most used components, one click from its menu, in
 * this order. Only those the panel shows are offered.
 */
export const COMMON_ITEMS: Record<string, string[]> = {
  mechanisms: ["TransferMechanism", "ProcessingMechanism", "DDM"],
  projections: ["MappingProjection"],
  compositions: ["Composition", "AutodiffComposition"],
  functions: ["Linear", "Logistic"],
};

/** How many recent components a category's menu lists. */
export const RECENT_IN_MENU = 3;

/**
 * #696: the quick sections at the top of a category's menu: Recent (this
 * category's, newest first), Favorites, then Common. Recent leaves out what
 * is already a favourite, so no row is listed twice in Recent and Favorites;
 * Common always lists the same rows, so they stay where they are.
 */
export function quickSections(
  category: TaxonomyNode,
  opts: { recent?: string[]; favorites?: string[]; withRecent?: boolean },
): MenuSection[] {
  const leaves = new Map<string, TaxonomyNode>();
  const collect = (n: TaxonomyNode) => {
    if (isLeaf(n)) leaves.set(n.def!.type, n);
    else n.children?.forEach(collect);
  };
  collect(category);
  const rows = (kind: string, types: string[]): TaxonomyNode[] =>
    types
      .filter((t) => leaves.has(t))
      .map((t) => ({ ...leaves.get(t)!, id: `${category.id}#${kind}.${t}` }));
  const out: MenuSection[] = [];
  const favs = (opts.favorites ?? []).filter((t) => leaves.has(t));
  if (opts.withRecent) {
    const recent = rows("recent", (opts.recent ?? []).filter((t) => !favs.includes(t))).slice(0, RECENT_IN_MENU);
    if (recent.length) out.push({ kind: "items", id: `${category.id}#recent`, heading: "Recent", leaves: recent });
    const fav = rows("favorites", favs);
    if (fav.length) out.push({ kind: "items", id: `${category.id}#favorites`, heading: "Favorites", leaves: fav });
  }
  const common = rows("common", COMMON_ITEMS[category.id] ?? []);
  if (common.length) out.push({ kind: "items", id: `${category.id}#common`, heading: "Common", leaves: common });
  return out;
}
