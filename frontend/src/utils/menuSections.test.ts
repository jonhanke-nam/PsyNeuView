import { describe, expect, it } from "vitest";
import { PNL_TAXONOMY_TREE, type TaxonomyNode } from "@/constants/pnlTypes";
import { RECENT_DEFAULT, countLeaves, isLeaf, mergedGroup, recentItems, treeLevel } from "./menuSections";

function find(id: string, nodes: TaxonomyNode[] = PNL_TAXONOMY_TREE): TaxonomyNode {
  for (const n of nodes) {
    if (n.id === id) return n;
    if (n.children) {
      try {
        return find(id, n.children);
      } catch {
        /* not here */
      }
    }
  }
  throw new Error(`no ${id}`);
}

/** A level as its rows: "TransferMechanism (base)", "▸ Recurrent (4)". */
const rows = (n: TaxonomyNode) => {
  const level = treeLevel(n);
  return [
    ...level.items.map((l) => l.label + (l.id === level.baseId ? " (base)" : "")),
    ...level.groups.map((g) => `▸ ${g.label} (${countLeaves(g.node)})`),
  ];
};

describe("the Components tree (#706, #707)", () => {
  it("Mechanisms: every group is a fold; Modulatory › Control is one merged fold", () => {
    expect(rows(find("mechanisms"))).toEqual(["▸ Processing (14)", "▸ Modulatory › Control (4)", "▸ Advanced (5)"]);
    expect(mergedGroup(find("mechanisms.modulatory")).id).toBe("mechanisms.modulatory.control");
  });

  it("Processing: its components first, base first, then its groups, each a fold", () => {
    expect(rows(find("mechanisms.processing"))).toEqual([
      "ProcessingMechanism (base)",
      "▸ Transfer (6)",
      "▸ Integrator (4)",
      "▸ Objective (3)",
    ]);
    expect(rows(find("mechanisms.processing.transfer"))).toEqual([
      "TransferMechanism (base)",
      "KohonenMechanism",
      "▸ Recurrent (4)",
    ]);
  });

  it("#707: at every level of the real tree, no component follows a group; nothing lost or shown twice", () => {
    const walk = (n: TaxonomyNode) => {
      if (!n.children) return;
      const level = treeLevel(n);
      expect(level.items.every(isLeaf), n.id).toBe(true);
      expect(level.groups.every((g) => !isLeaf(g.node)), n.id).toBe(true);
      // Each component sits in exactly one fold (or the root level).
      const shown = level.items.length + level.groups.reduce((sum, g) => sum + countLeaves(g.node), 0);
      expect(shown, n.id).toBe(countLeaves(n));
      level.groups.forEach((g) => walk(g.node));
    };
    PNL_TAXONOMY_TREE.forEach(walk);
  });

  it("a merged fold only merges a group holding nothing but one subgroup", () => {
    const leaf = (id: string): TaxonomyNode => ({ id, label: id, def: { type: id, color: "", defaults: {}, icon: "" } });
    const chain: TaxonomyNode = { id: "a", label: "A", children: [{ id: "a.b", label: "B", children: [{ id: "a.b.c", label: "C", children: [leaf("x")] }] }] };
    expect(mergedGroup(chain)).toMatchObject({ id: "a.b.c", label: "A › B › C" });
    const withItem: TaxonomyNode = { id: "a", label: "A", children: [leaf("y"), { id: "a.b", label: "B", children: [leaf("x")] }] };
    expect(mergedGroup(withItem)).toMatchObject({ id: "a", label: "A" });
    // A group with one component stays a group (#608 decision 4).
    expect(mergedGroup({ id: "s", label: "Selection", children: [leaf("OneHot")] })).toMatchObject({ id: "s", label: "Selection" });
  });
});

describe("Recent (#706)", () => {
  it("a category's recent components, newest first, up to the count, with ids of their own", () => {
    const recent = ["Linear", "DDM", "KWTAMechanism", "LCAMechanism", "IntegratorMechanism"];
    const got = recentItems(find("mechanisms"), recent, RECENT_DEFAULT);
    expect(got.map((l) => l.label)).toEqual(["DDM", "KWTAMechanism", "LCAMechanism"]);
    expect(got.every((l) => l.id.startsWith("mechanisms#recent."))).toBe(true);
    expect(recentItems(find("mechanisms"), recent, 1).map((l) => l.label)).toEqual(["DDM"]);
    expect(recentItems(find("functions"), recent, 10).map((l) => l.label)).toEqual(["Linear"]);
  });
});
