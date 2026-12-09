import { describe, expect, it } from "vitest";
import { PNL_TAXONOMY_TREE, type TaxonomyNode } from "@/constants/pnlTypes";
import { COMMON_ITEMS, GROUPS_HEADING, INLINE_MAX, RECENT_IN_MENU, buildMenuSections, countLeaves, quickSections, type MenuSection } from "./menuSections";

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

/** A section as "HEADING: a, b" or "HEADING: Group ▸". */
const show = (s: MenuSection) =>
  s.kind === "items"
    ? `${s.heading}: ${s.leaves.map((l) => l.label + (l.id === s.baseId ? " (base)" : "")).join(", ")}`
    : `${s.heading}: ${s.groups.map((g) => `${g.label} ▸`).join(", ")}`;

describe("menu sections (#695)", () => {
  it("Transfer: its own components under TRANSFER, Recurrent in place under its own heading", () => {
    expect(buildMenuSections(find("mechanisms.processing.transfer")).map(show)).toEqual([
      "Transfer: TransferMechanism (base), KohonenMechanism",
      "Recurrent: RecurrentTransferMechanism (base), KWTAMechanism, LCAMechanism, ContrastiveHebbianMechanism",
    ]);
  });

  it("Processing: small subgroups in place, in PsyNeuLink's order", () => {
    expect(buildMenuSections(find("mechanisms.processing")).map(show)).toEqual([
      "Processing: ProcessingMechanism (base), LeabraMechanism",
      "Transfer: TransferMechanism (base), KohonenMechanism",
      "Recurrent: RecurrentTransferMechanism (base), KWTAMechanism, LCAMechanism, ContrastiveHebbianMechanism",
      "Integrator: IntegratorMechanism (base), TimerMechanism, DDM, EpisodicMemoryMechanism",
      "Objective: ObjectiveMechanism (base)",
      "Comparator: ComparatorMechanism (base), PredictionErrorMechanism",
    ]);
  });

  it("Mechanisms: the large group folds on its own, below the components; a group with nothing of its own passes its name down", () => {
    expect(buildMenuSections(find("mechanisms")).map(show)).toEqual([
      "Modulatory › Control: ControlMechanism (base), AGTControlMechanism, LCControlMechanism, GatingMechanism",
      "Advanced: LearningMechanism, AutoAssociativeLearningMechanism, KohonenLearningMechanism, EMStorageMechanism, OptimizationControlMechanism",
      `${GROUPS_HEADING}: Processing ▸`,
    ]);
  });

  it("#707: at every level of the real tree, no component follows a group, and there is one Groups section at most", () => {
    const walk = (n: TaxonomyNode) => {
      if (!n.children) return;
      const kinds = buildMenuSections(n).map((s) => s.kind);
      const firstGroup = kinds.indexOf("groups");
      if (firstGroup >= 0) expect(kinds.slice(firstGroup), n.id).toEqual(["groups"]);
      n.children.forEach(walk);
    };
    PNL_TAXONOMY_TREE.forEach(walk);
  });

  it("#707: large groups between small ones still go below every component", () => {
    const leaves = (p: string, k: number): TaxonomyNode[] =>
      Array.from({ length: k }, (_, i) => ({ id: `${p}.${i}`, label: `L${i}`, def: { type: `L${i}`, color: "", defaults: {}, icon: "" } }));
    const tree: TaxonomyNode = {
      id: "r",
      label: "Root",
      children: [
        { id: "r.big", label: "Big", children: leaves("r.big", INLINE_MAX + 1) },
        { id: "r.small", label: "Small", children: leaves("r.small", 2) },
        { id: "r.big2", label: "Big2", children: leaves("r.big2", INLINE_MAX + 1) },
        ...leaves("r", 1),
      ],
    };
    expect(buildMenuSections(tree).map(show)).toEqual(["Root: L0", "Small: L0, L1", `${GROUPS_HEADING}: Big ▸, Big2 ▸`]);
  });

  it("every level of the real tree: components only under headings, every component once, groups only when large", () => {
    const walk = (n: TaxonomyNode) => {
      if (!n.children) return;
      const sections = buildMenuSections(n);
      const shown: string[] = [];
      for (const s of sections) {
        expect(s.heading.length).toBeGreaterThan(0);
        if (s.kind === "items") {
          expect(s.leaves.every((l) => !!l.def && !l.children)).toBe(true);
          shown.push(...s.leaves.map((l) => l.id));
        } else {
          for (const g of s.groups) {
            expect(countLeaves(g)).toBeGreaterThan(INLINE_MAX);
            shown.push(`group:${g.id}`);
          }
        }
      }
      // Nothing lost, nothing twice: each component appears in place or inside a large group.
      const expected: string[] = [];
      const collect = (m: TaxonomyNode) => {
        for (const c of m.children ?? []) {
          if (!c.children) expected.push(c.id);
          else if (countLeaves(c) > INLINE_MAX) expected.push(`group:${c.id}`);
          else collect(c);
        }
      };
      collect(n);
      expect([...shown].sort()).toEqual([...expected].sort());
      n.children.forEach(walk);
    };
    PNL_TAXONOMY_TREE.forEach(walk);
  });

  it("a one-component group is still a headed section", () => {
    const tree: TaxonomyNode = {
      id: "f",
      label: "Functions",
      children: [{ id: "f.sel", label: "Selection", children: [{ id: "f.sel.onehot", label: "OneHot", def: { type: "OneHot", color: "", defaults: {}, icon: "" } }] }],
    };
    expect(buildMenuSections(tree).map(show)).toEqual(["Selection: OneHot"]);
  });

  it("the size limit is the rule: a group one larger drills down", () => {
    const leaves = (p: string, k: number): TaxonomyNode[] =>
      Array.from({ length: k }, (_, i) => ({ id: `${p}.${i}`, label: `L${i}`, def: { type: `L${i}`, color: "", defaults: {}, icon: "" } }));
    const tree: TaxonomyNode = {
      id: "r",
      label: "Root",
      children: [
        { id: "r.small", label: "Small", children: leaves("r.small", INLINE_MAX) },
        { id: "r.big", label: "Big", children: leaves("r.big", INLINE_MAX + 1) },
        { id: "r.big2", label: "Big2", children: leaves("r.big2", INLINE_MAX + 2) },
      ],
    };
    expect(buildMenuSections(tree).map((s) => `${s.kind}:${s.heading}`)).toEqual(["items:Small", `groups:${GROUPS_HEADING}`]);
    const groups = buildMenuSections(tree)[1];
    expect(groups.kind === "groups" && groups.groups.map((g) => g.label)).toEqual(["Big", "Big2"]);
  });
});

describe("quick sections (#696)", () => {
  const mech = () => find("mechanisms");
  it("every category has common items, all of them real components of that category", () => {
    for (const cat of PNL_TAXONOMY_TREE.filter((n) => n.id !== "ports")) {
      const common = quickSections(cat, {}).find((s) => s.heading === "Common");
      if (!(cat.id in COMMON_ITEMS)) continue;
      expect(common, cat.id).toBeDefined();
      expect(common!.kind === "items" && common!.leaves.map((l) => l.def!.type)).toEqual(COMMON_ITEMS[cat.id]);
    }
  });
  it("a strip menu: Recent (this category's, newest first), Favorites, then Common", () => {
    const secs = quickSections(mech(), {
      recent: ["Linear", "DDM", "KWTAMechanism", "LCAMechanism", "IntegratorMechanism", "TimerMechanism"],
      favorites: ["LCAMechanism"],
      withRecent: true,
    });
    expect(secs.map(show)).toEqual([
      "Recent: DDM, KWTAMechanism, IntegratorMechanism".slice(0),
      "Favorites: LCAMechanism",
      "Common: TransferMechanism, ProcessingMechanism, DDM",
    ]);
    expect(RECENT_IN_MENU).toBe(3);
    // Rows have their own ids, so the same component can sit in Common and its group.
    const ids = secs.flatMap((s) => (s.kind === "items" ? s.leaves.map((l) => l.id) : []));
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("the open panel: Common only (its Recent and Favorites are at its top)", () => {
    expect(quickSections(mech(), { recent: ["DDM"], favorites: ["LCAMechanism"] }).map((s) => s.heading)).toEqual(["Common"]);
  });
  it("only components the panel shows are offered", () => {
    const pruned: TaxonomyNode = { ...mech(), children: [find("mechanisms.processing.integrator")] };
    expect(quickSections(pruned, {}).map(show)).toEqual(["Common: DDM"]);
  });
});
