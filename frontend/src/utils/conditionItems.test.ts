/** The conditions as Components panel items, and where one can go (#770, step C). */
import { readFileSync } from "fs";
import path from "path";
import { beforeAll, describe, expect, it } from "vitest";
import { ALL_PNL_DEFS, PANEL_CATEGORIES, collectAllDefs } from "@/constants/pnlTypes";
import { asksFor, conditionItem, conditionQuestion, conditionSays, conditionTarget, conditionsTree, offeredForNode, registerConditions } from "./conditionItems";
import { iconForType } from "./componentIcons";
import { displayName, groupPathText, matchesSearch, rowTooltip } from "./paletteText";
import type { Catalog, Schedule } from "./schedule";

const catalog = JSON.parse(readFileSync(path.join(__dirname, "__fixtures__", "conditionCatalog.json"), "utf8")) as Catalog;
const listed = () => collectAllDefs([conditionsTree(catalog)!]).map((d) => d.type);
beforeAll(() => registerConditions(catalog));

describe("the Conditions category", () => {
  it("is last in the panel, and lists every condition a node can have once", () => {
    expect(PANEL_CATEGORIES[PANEL_CATEGORIES.length - 1]).toBe("conditions");
    expect(listed().sort()).toEqual(catalog.conditions.filter(offeredForNode).map((c) => c.type).sort());
    expect(listed()).not.toContain("BeforeNodes");
    expect(listed().length).toBeGreaterThan(40);
  });

  it("shares no name with a component, as the panel finds both by name", () => {
    const components = new Set(ALL_PNL_DEFS.map((d) => d.type));
    expect(listed().filter((t) => components.has(t))).toEqual([]);
  });

  it("says each in plain words, PsyNeuLink's name in its tooltip", () => {
    expect(displayName("AfterNCalls", "full")).toBe("After it has run N times");
    expect(rowTooltip({ type: "AfterNCalls" })).toBe(
      "After it has run N times — AfterNCalls. Runs after another node has run N times. Then on every pass until the trial ends. " +
      "Counted afresh in each trial. To add it, drag onto the node that waits, or click it and then click that node.",
    );
    for (const type of listed()) {
      const c = conditionItem(type)!;
      for (const said of [conditionSays(c), conditionQuestion(c, "RESPONSE")]) expect(said, type).toMatch(/^[A-Z][^{}|]*[.?]$/);
      expect(conditionSays(c), type).not.toMatch(/\s[.,]|undefined/);
      expect(iconForType(type), type).not.toBeNull();
    }
  });

  it("is found by its words, its PsyNeuLink name and its group", () => {
    for (const asked of ["after it has run", "afterncalls", "another node"]) expect(matchesSearch("AfterNCalls", asked), asked).toBe(true);
    expect(matchesSearch("AtPass", "afterncalls")).toBe(false);
    expect(groupPathText("AfterNCalls")).toBe("AfterNCalls · Conditions ▸ After another node");
  });

  it("asks only when there is something to choose", () => {
    expect(listed().filter((t) => !asksFor(conditionItem(t)!)).sort()).toEqual(["Always", "AtRunStart", "AtTrialStart", "Never"]);
  });
});

describe("where a condition can go", () => {
  const schedule = (more: Partial<Schedule>): Schedule => ({
    name: "Task", varName: "task", codeVar: "task", path: [], type: "Composition", mode: "STANDARD",
    nodes: [{ name: "A", varName: "a" }, { name: "B", varName: "b" }, { name: "loose", varName: null }, { name: "Target", varName: null, learning: true }],
    order: [["A"], ["B"]], after: {}, conditions: [], ignored: [], ordering: [], stops: [], stopsEditable: true, stopsLine: null, ...more,
  });
  const on = (label: string, type: string, s: Schedule[], nodeType = "mechanismNode") =>
    conditionTarget({ id: label, type: nodeType, data: { label, varName: label.toLowerCase() } }, type, s);
  const why = (...args: Parameters<typeof on>) => (on(...args) as { refusal?: string }).refusal;

  it("goes on a node of the composition that schedules it, a composition inside another too", () => {
    const inner = schedule({ name: "Inner", path: ["Task"], codeVar: "inner", nodes: [{ name: "C", varName: "c" }, { name: "D", varName: "d" }] });
    const both = [schedule({ nodes: [{ name: "A", varName: "a" }, { name: "Inner", varName: "inner" }] }), inner];
    expect(on("C", "AfterNCalls", both)).toMatchObject({ schedule: { name: "Inner" }, name: "C", varName: "c" });
    expect(on("Inner", "AfterNCalls", both, "compositionNode")).toMatchObject({ schedule: { name: "Task" }, varName: "inner" });
    expect(why("C", "TimeInterval", both)).toMatch(/model time/);
  });

  it("says why it can't go anywhere else", () => {
    const s = schedule({ controller: { name: "Control", when: "after", scale: "TRIAL" } });
    expect(why("Control", "AtPass", [s])).toMatch(/controller/);
    expect(why("Task", "AtPass", [s], "compositionNode")).toMatch(/whole model/);
    expect(why("Elsewhere", "AtPass", [s])).toMatch(/nothing schedules it/);
    expect(why("loose", "AtPass", [s])).toMatch(/without a name of its own/);
    expect(why("Target", "AtPass", [s])).toBeTruthy();
    expect(why("A", "AtPass", [s], "cimNode")).toMatch(/can't have a condition/);
    expect(why("A", "AtPass", [s], "learnedProjectionNode")).toMatch(/projection/);
    expect(why("A", "AtPass", [schedule({ codeVar: null })])).toMatch(/sets its own schedule/);
    expect(why("A", "AfterNCalls", [schedule({ nodes: [{ name: "A", varName: "a" }] })])).toMatch(/no other node/);
  });

  it("leaves a condition only the code can change alone, but still takes an order beside it", () => {
    const own = { owner: "A", ownerVar: "a", source: "code" as const, line: 1, editable: false, why: "It is made in a loop.", condition: { type: "AtPass", args: { n: 0 }, code: "" } };
    const s = schedule({ conditions: [own] });
    expect(why("A", "AtPass", [s])).toContain("It is made in a loop.");
    expect(why("A", "BeforeNode", [s])).toBeUndefined();
  });
});
