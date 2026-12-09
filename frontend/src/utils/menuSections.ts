/**
 * #695: how a Components menu level is laid out, in the open panel and in the
 * strip's menus alike.
 *
 * - Every component sits under a heading naming its kind ("Transfer",
 *   "Recurrent"); components and groups never share a level unheaded.
 * - A subgroup of up to INLINE_MAX components is shown in place, as its own
 *   headed section, rather than as another level to open.
 * - Only larger subgroups are opened (drilled into), and they are listed
 *   together under a "Groups" heading.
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
 * first, under its own name, then each subgroup in PsyNeuLink's order, small
 * ones in place and large ones (consecutive ones together) under "Groups".
 */
export function buildMenuSections(node: TaxonomyNode, inlineMax = INLINE_MAX): MenuSection[] {
  const out: MenuSection[] = [];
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
      const last = out[out.length - 1];
      if (last && last.kind === "groups") last.groups.push(g);
      else out.push({ kind: "groups", id: `${n.id}#groups`, heading: GROUPS_HEADING, groups: [g] });
    }
  };
  walk(node, node.label);
  return out;
}
