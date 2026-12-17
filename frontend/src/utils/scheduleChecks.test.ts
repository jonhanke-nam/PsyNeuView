/**
 * The schedule warnings (#770) against what PsyNeuLink did with each model:
 * scheduleCases.json is written by backend/tests/test_schedule_checks.py from
 * real runs. A warning must never be wrong; saying nothing is always allowed.
 */
import { existsSync, readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { againstArrows, contradictions, neverFinishes, neverRuns, noLimit, overruled, withCondition, withoutContradiction, withStop } from "./scheduleChecks";
import { type Catalog, type Condition, type OrderingCondition, type Schedule } from "./schedule";
import { explainNever, newTrouble, noLimitTrouble, scheduleTrouble, whyStopped } from "./scheduleWhy";

interface Refused { composition: string; nodes: string[]; rule: boolean; trial: number }
interface Case {
  schedule: Schedule;
  neverRan?: string[];
  stillGoing?: boolean;
  fails?: string;
  /** Every schedule, where one composition is inside another. */
  schedules?: Schedule[];
  /** What the server says of it (never_finishes.py). */
  refused: Refused | null;
  /** The same, of a run of three trials. */
  refusedOf3: Refused | null;
  /** The trial still going after 60 passes, the later of the two orders; null if either got through three. */
  endless: number | null;
  /** Its first trial was still going after 60 passes, in both orders. */
  firstNeverEnds: boolean;
}
const CATALOG = JSON.parse(readFileSync(path.join(__dirname, "__fixtures__", "conditionCatalog.json"), "utf8")) as Catalog;
const about = (c: Case, owner?: string) => scheduleTrouble(c.schedules ?? [c.schedule], c.schedule, CATALOG, owner);
const read = (file: string) => JSON.parse(readFileSync(file, "utf8")) as Record<string, Case>;
const CASES = read(path.join(__dirname, "__fixtures__", "scheduleCases.json"));

/** Every warning about nodes that can't run, held against the run. */
function held(cases: Record<string, Case>) {
  const wrong: string[] = [];
  let warned = 0;
  let missed = 0;
  for (const [name, c] of Object.entries(cases)) {
    if (c.fails) continue;
    const never = neverRuns(c.schedule);
    warned += never.length;
    missed += c.neverRan!.filter((n) => !never.includes(n)).length;
    if (never.some((n) => !c.neverRan!.includes(n))) wrong.push(`${name}: said ${never} could never run; only ${c.neverRan} didn't`);
  }
  return { wrong, warned, missed };
}

/** #799: what isn't run, held against the run, and against the server's own check. */
function refused(cases: Record<string, Case>) {
  const wrong: string[] = [];
  let refusals = 0;
  let missed = 0;
  for (const [name, c] of Object.entries(cases)) {
    const why = neverFinishes(c.schedules ?? [c.schedule], c.schedule);
    if (why && !c.firstNeverEnds) wrong.push(`${name}: refused, and its first trial ends`);
    const three = neverFinishes(c.schedules ?? [c.schedule], c.schedule, 3);
    if (three && (c.endless === null || c.endless > three.trial)) wrong.push(`${name}: refused for three trials, and they finish`);
    for (const [mine, server] of [[why, c.refused], [three, c.refusedOf3]]) {
      const said = mine && { composition: mine.composition, nodes: mine.nodes, rule: mine.rule, trial: mine.trial };
      if (JSON.stringify(said) !== JSON.stringify(server)) wrong.push(`${name}: the page says ${JSON.stringify(said)}, the server ${JSON.stringify(server)}`);
    }
    if (why) refusals++;
    else if (c.firstNeverEnds) missed++;
  }
  return { wrong, refusals, missed };
}

describe("a model that can never finish (#799)", () => {
  it("is never said of one that finishes, and the server says the same", () => {
    const { wrong, refusals } = refused(CASES);
    expect(wrong).toEqual([]);
    expect(refusals).toBeGreaterThan(20);
  });

  it.each(["never", "from the third trial", "stopping on a node from the third trial", "a stopping rule never met", "inside, never"])(
    "sees it in %s", (name) => expect(about(CASES[name])?.level).toBe("error"));

  it("leaves alone a node that never runs in a model that finishes", () => {
    expect(about(CASES["never, with a stopping rule"], "B")).toBeNull(); // switched off on purpose
    expect(about(CASES["two trials at once"], "B")).toMatchObject({ level: "warning", head: "B never runs." });
    expect(about(CASES["in the first trial only"])).toBeNull();
  });

  it("knows how many trials a run can have", () => {
    const { schedule } = CASES["in the first two trials only"];
    expect(neverFinishes([schedule], schedule, 2)).toBeNull();
    expect(neverFinishes([schedule], schedule, 3)).toMatchObject({ trial: 2, nodes: ["B"] });
  });

  it("tells of a stopping rule before it is written", () => {
    const { schedule } = CASES["no conditions"];
    const never: Condition = { type: "Never", args: {}, code: "" };
    expect(newTrouble([schedule], schedule, withStop(schedule, "TRIAL", never), CATALOG)).toMatchObject({
      level: "error", words: "This model can never finish. The rule for when a trial ends is set to Never, so no trial ever ends.",
    });
  });
});

describe("nodes that can never run", () => {
  it("is never said of a node that ran, or of a model that stopped", () => {
    const { wrong, warned } = held(CASES);
    expect(wrong).toEqual([]);
    expect(warned).toBeGreaterThan(20);
  });

  // More models than are kept: PNV_CASES=1500 PNV_WRITE_CASES=<file> on the backend test.
  const more = process.env.PNV_CASES_FILE;
  it.skipIf(!more || !existsSync(more))("holds for many more put together by chance", () => {
    const { wrong, warned, missed } = held(read(more!));
    const runs = refused(read(more!));
    console.log(`refused ${runs.refusals} models; ${runs.missed} more never finished their first trial`);
    expect(runs.wrong).toEqual([]);
    console.log(`warned of ${warned} nodes; ${missed} more never ran without a warning`);
    expect(wrong).toEqual([]);
  });

  it.each([
    ["two different passes", "B"],
    ["two passes, nested", "B"],
    ["a pass before and after", "B"],
    ["odd and even", "B"],
    ["two counts of one node", "B"],
    ["each waits for the other", "A"],
    ["three in a ring", "A"],
    ["a node waits for itself", "D"],
    ["every node has run", "B"],
    ["never", "B"],
    ["only the first never", "B"],
    ["two trials at once", "B"],
  ])("sees it in %s", (name, node) => expect(neverRuns(CASES[name].schedule)).toContain(node));

  it.each(["no conditions", "two passes, either", "every second and every third", "passes of a trial and of a run",
    "counts of two nodes", "one may start without the other", "a node runs until it has run", "first of two trials", "finished"])(
    "says nothing of %s", (name) => expect(about(CASES[name])).toBeNull());

  it("tells before it is written", () => {
    const never: Condition = { type: "Never", args: {}, code: "" };
    const { schedule } = CASES["no conditions"];
    expect(newTrouble([schedule], schedule, withCondition(schedule, "B", never), CATALOG, "B")?.words).toMatch(/^B is set never to run\./);
    expect(scheduleTrouble([schedule], schedule, CATALOG, "B")).toBeNull();
  });
});

describe("the order", () => {
  const last = (name: string): [Schedule, OrderingCondition] => {
    const { schedule } = CASES[name];
    const c = schedule.ordering[schedule.ordering.length - 1];
    return [{ ...schedule, ordering: schedule.ordering.slice(0, -1) }, c];
  };

  it.each(["before and after", "after and before", "each before the other", "with and before", "before and with", "after and free of"])(
    "%s contradict, and PsyNeuLink follows one", (name) => {
      const [before, added] = last(name);
      expect(contradictions(before, added).direct.map((c) => c.id)).toEqual([before.ordering[0].id]);
      const { schedule } = CASES[name];
      expect(schedule.ordering.filter((c) => overruled(schedule, c))).toHaveLength(1);
    });

  it("a circle of three names the others in it", () => {
    const [before, added] = last("round in a circle");
    const found = contradictions(before, added);
    expect(found.direct).toEqual([]);
    expect(found.circle.map((c) => c.owner)).toEqual(["A", "B"].sort());
  });

  it("orders that agree do not", () => {
    const [before, added] = last("orders that agree");
    expect(contradictions(before, added)).toEqual({ direct: [], circle: [] });
  });

  it("every order that isn't followed contradicts another", () => {
    for (const { schedule } of Object.values(CASES)) {
      for (const c of schedule.ordering.filter((x) => overruled(schedule, x))) {
        const { direct, circle } = contradictions(schedule, c, c.id);
        expect(direct.length + circle.length).toBeGreaterThan(0);
      }
    }
  });

  it.each([["against an arrow", { from: "A", to: "B" }], ["against two arrows", { from: "A", to: "C" }], ["with the node it feeds", { from: "A", to: "B" }]])(
    "%s says which arrow", (name, arrow) => {
      const { schedule } = CASES[name];
      expect(againstArrows(schedule, schedule.ordering[0])).toEqual(arrow);
      // and the order does win, as the note says
      expect(overruled(schedule, schedule.ordering[0])).toBe(false);
    });

  it("along an arrow isn't against it", () => {
    const { schedule } = CASES["along an arrow"];
    expect(againstArrows(schedule, schedule.ordering[0])).toBeNull();
  });

  it("keeps the nodes the two don't disagree about", () => {
    const ref = (node: string) => ({ node, varName: node });
    const present = { ...CASES["before and after"].schedule.ordering[0], owner: "A", condition: { type: "BeforeNodes", args: { nodes: [ref("B"), ref("D")] }, code: "" } };
    const added = { owner: "A", condition: { type: "AfterNode", args: { nodes: [ref("D")] }, code: "" } };
    expect(withoutContradiction(present, added)).toMatchObject({ type: "BeforeNode", args: { nodes: [ref("B")] } });
    expect(withoutContradiction({ ...present, condition: { ...added.condition, type: "BeforeNode" } }, added)).toBeNull();
  });
});

describe("a trial with no limit (#799)", () => {
  // Written by backend/tests/test_pass_limit.py: whether a trial ended though the value was never reached.
  const cases = JSON.parse(readFileSync(new URL("./__fixtures__/noLimitCases.json", import.meta.url), "utf8")) as Record<string, { schedules: Schedule[]; ended: boolean }>;

  // These went on too, and nothing is said: it can't be told from the schedule.
  const unsaid = ["a threshold on a count", "finished, a node that goes on by itself"];
  it.each(Object.keys(cases))("says it of %s only if it went on", (name) => {
    const { schedules, ended } = cases[name];
    expect(noLimit(schedules, schedules[0]) !== null).toBe(!ended && !unsaid.includes(name));
  });

  it("names what the trial can't end without", () => {
    const of = (name: string) => noLimit(cases[name].schedules, cases[name].schedules[0])!.needs.map((n) => [n.owner, n.condition.type]);
    expect(of("a threshold")).toEqual([["R", "Threshold"]]);
    expect(of("a rule on a threshold")).toEqual([[null, "Threshold"]]);
    expect(of("finished, a DDM that steps")).toEqual([["R", "WhenFinished"]]);
    expect(of("either of two thresholds")).toEqual([]);
  });

  it("says so at the node that waits, with a way to add a limit", () => {
    const { schedules } = cases["finished, a DDM that steps"];
    const all = noLimitTrouble(schedules, schedules[0], CATALOG)!;
    expect(all).toMatchObject({ level: "warning", head: "This trial has no limit." });
    expect(all.words).toMatch(/^This trial has no limit\. It ends only when \w+ reaches its threshold\.$/);
    expect(all.causes[0].fixes.map((f) => f.words)).toEqual(["Add a limit…"]);
    expect(noLimitTrouble(schedules, schedules[0], CATALOG, "R")?.words).toBe(all.words);
    expect(noLimitTrouble(schedules, schedules[0], CATALOG, schedules[0].nodes.find((n) => n.name !== "R")!.name)).toBeNull();
  });

  it("a stopped run says why, with both ways to change it, and only of the model that ran", () => {
    const { schedules } = cases["finished, a DDM that steps"];
    const stopped = { message: "Stopped at 1,000 passes in trial 1, waiting for R to run.", composition: schedules[0].name };
    const now = whyStopped(schedules, stopped, CATALOG, true)!;
    expect(now.words).toMatch(/^Stopped at 1,000 passes in trial 1, waiting for R to run\. The trial ends only when \w+ reaches its threshold\.$/);
    expect(now.causes[0].fixes.map((f) => f.words)).toEqual(["Add a limit…"]);
    // Changed since: only what happened. Another composition's schedule is never blamed.
    expect(whyStopped(schedules, stopped, CATALOG, false)).toMatchObject({ words: stopped.message, causes: [] });
    expect(whyStopped(schedules, { ...stopped, composition: "gone" }, CATALOG, true)).toBeNull();
  });
});

/**
 * What happens, why, and what would fix it. The same words, and each fix, are
 * tried on real runs in e2e/never-finishes-why.spec.ts.
 */
describe("the reason, in words (#799)", () => {
  const END = "A trial ends only when every node has run, so this model can never finish.";
  const BOTH = "It has to run on pass 1 and on pass 3 of each trial at once, and no pass is both.";
  it.each([
    ["two different passes", "B", `B never runs. ${BOTH} ${END}`],
    ["two different passes", "C", `C never runs. It waits for B, and B never runs because ${BOTH.replace("It", "it")} ${END}`],
    ["two counts of one node", "B", `B never runs. It has to run when A has run exactly 1 time and when A has run exactly 3 times at once, and it can't be both. ${END}`],
    ["each waits for the other", "A", `A never runs. A waits for D, and D waits for A, so neither can start. ${END}`],
    ["a node waits for itself", "D", `D never runs. D waits for itself to run, so it can't start. ${END}`],
    ["every node has run", "B", `B never runs. B waits for every node to run, itself included, so it can't start. ${END}`],
    ["never", "B", `B is set never to run. ${END}`],
    ["never", "C", `C never runs. It waits for B, and B is set never to run. ${END}`],
    ["never, stopping on it", "B", "B is set never to run. A trial ends only after C has run 1 time, and that waits for B, so this model can never finish."],
    ["after the first trial", "B", "This model can never finish. A trial ends only when every node has run. B waits for the first trial to end, and the first trial waits for B."],
    ["two trials at once", "B", "B never runs. It has to run on trial 0 and on trial 1 of each run at once, and no trial is both."],
    ["never, with a stopping rule", "C", "C never runs. It waits for B, and B is set never to run."],
  ])("%s: %s", (name, node, words) => expect(about(CASES[name], node)?.words).toBe(words));

  it("about the whole model", () => {
    expect(about(CASES["two different passes"])?.words).toBe(`This model can never finish. A trial ends only when every node has run. ${BOTH.replace("It", "B")}`);
    expect(about(CASES["a stopping rule on two passes"])?.words).toBe("This model can never finish. A trial has to end on pass 1 and on pass 3 of each trial at once, and no pass is both.");
    expect(about(CASES["inside, never"])?.words).toBe("This model can never finish. INNER, inside it, can never finish. A trial of INNER ends only when every node has run. D is set never to run.");
    expect(about(CASES["two trials at once"])?.head).toBe("B and C never run.");
  });

  it("about a run with more trials than it can get through", () => {
    const of = (name: string) => {
      const { schedule } = CASES[name];
      return explainNever([schedule], schedule, neverFinishes([schedule], schedule, 3)!, CATALOG, 3).words;
    };
    expect(of("in the first trial only")).toBe("This run can't get past trial 1. B runs only in the first trial, and the second waits for it.");
    expect(of("in the first two trials only")).toBe("This run can't get past trial 2. B runs only in the first 2 trials, and the third waits for it.");
    expect(of("not in the second trial")).toBe("This run can't get past trial 1. B can't run in the second trial, and that trial waits for it.");
  });

  it("offers only what would fix it", () => {
    const fixes = (name: string, node: string) => about(CASES[name], node)!.causes[0].fixes.map((f) => f.words);
    const STOP = "Change when a trial ends…";
    expect(fixes("two different passes", "B")).toEqual(["Change “all” to “any”", "Remove “on pass 1 of each trial”", "Remove “on pass 3 of each trial”", STOP]);
    expect(fixes("each waits for the other", "A")).toEqual(["Remove the condition on A", "Remove the condition on D", STOP]);
    expect(fixes("never", "C")).toEqual(["Show B", STOP]);
    expect(fixes("two trials at once", "C")).toEqual(["Show B"]);
    expect(about(CASES["a stopping rule never met"])!.causes[0].fixes.map((f) => f.words)).toEqual(["Use the default rule", STOP]);
  });

  it("a fix it offers leaves nothing wrong that wasn't there", () => {
    for (const [name, c] of Object.entries(CASES)) {
      if (c.schedules) continue;
      for (const n of c.schedule.nodes) {
        const t = about(c, n.name);
        for (const f of t?.causes[0].fixes ?? []) {
          if (f.kind !== "remove") continue;
          const after = { ...c.schedule, conditions: c.schedule.conditions.filter((x) => x.owner !== f.owner) };
          expect(neverRuns(after), `${name}: ${f.words}`).not.toContain(n.name);
        }
      }
    }
  });
});
