/**
 * The Components panel's order (#769): Compositions, Mechanisms, Projections,
 * Functions, Conditions, set once, in PANEL_CATEGORIES. That the strip, the open panel and
 * the keyboard follow it is in e2e/components-order.spec.ts.
 */
import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { collectAllDefs, PANEL_CATEGORIES, PANEL_TAXONOMY, PNL_TAXONOMY_TREE } from "./pnlTypes";

describe("the Components panel's order (#769)", () => {
  it("is Compositions, Mechanisms, Projections, Functions, Conditions", () => {
    expect(PANEL_TAXONOMY.map((n) => n.label)).toEqual(["Compositions", "Mechanisms", "Projections", "Functions", "Conditions"]);
  });

  it("lists every category named, each in the tree once", () => {
    expect(PANEL_TAXONOMY.map((n) => n.id)).toEqual([...PANEL_CATEGORIES]);
    expect(new Set(PNL_TAXONOMY_TREE.map((n) => n.id)).size).toBe(PNL_TAXONOMY_TREE.length);
  });

  it("orders the components search and Favorites list", () => {
    const groups = collectAllDefs(PANEL_TAXONOMY).map((d) => PANEL_TAXONOMY.findIndex((n) => collectAllDefs([n]).includes(d)));
    expect(groups).toEqual([...groups].sort((a, b) => a - b));
  });

  it("is read from that one place by the panel", () => {
    const panel = readFileSync(path.join(import.meta.dirname, "../components/graph/PaletteSidebar.tsx"), "utf8");
    expect(panel).toContain("PANEL_TAXONOMY");
    expect(panel).not.toMatch(/"(compositions|mechanisms|projections|functions)"/);
  });
});
