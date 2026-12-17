/**
 * What is wrong with a schedule, or would be (#770): ordering conditions that
 * contradict, ones that go against the model's arrows, and nodes that can
 * never run. For the Inspector, the right-click menu, and dropping a condition
 * from the Components panel.
 *
 * A warning is never a guess. "Could never run" is said only where it follows
 * from what PsyNeuLink does; anything else is left unsaid, and Stop still
 * works. Each claim is tried on real runs in test_schedule_checks.py.
 */
import { isNodeRef, stepOf, type ArgValue, type Condition, type OrderingCondition, type Schedule } from "./schedule";

// ── The order nodes run in ──────────────────────────────────────────────

type Link = { kind: "first" | "with" | "free"; a: string; b: string };

interface Order {
  owner: string;
  condition: Condition;
}

/** What an ordering condition asks: a before b, a with b, or b free of a. */
function links({ owner, condition }: Order): Link[] {
  const targets = [condition.args.nodes, condition.args.node].flat().filter(isNodeRef).map((r) => r.node);
  switch (condition.type) {
    case "BeforeNode":
    case "BeforeNodes":
    case "AddEdgeTo":
      return targets.map((t) => ({ kind: "first", a: owner, b: t }));
    case "AfterNode":
    case "AfterNodes":
      return targets.map((t) => ({ kind: "first", a: t, b: owner }));
    case "WithNode":
      return targets.map((t) => ({ kind: "with", a: owner, b: t }));
    case "RemoveEdgeFrom":
      return targets.map((t) => ({ kind: "free", a: t, b: owner }));
    default:
      return []; // a custom one: only its code knows
  }
}

function opposed(x: Link, y: Link): boolean {
  const same = x.a === y.a && x.b === y.b;
  const turned = x.a === y.b && x.b === y.a;
  if (x.kind === "first" && y.kind === "first") return turned;
  if (x.kind === "with" || y.kind === "with") return x.kind !== y.kind && x.kind !== "free" && y.kind !== "free" && (same || turned);
  return x.kind !== y.kind && same; // "b after a" and "b free of a"
}

export interface Contradictions {
  /** Each says the opposite of the new one. */
  direct: OrderingCondition[];
  /** With no direct one: these and the new one go round in a circle, so one has to go. */
  circle: OrderingCondition[];
}

/** The ordering conditions that can't all hold with `added`. `instead` is the one it replaces. */
export function contradictions(schedule: Schedule, added: Order, instead?: string): Contradictions {
  const others = schedule.ordering.filter((c) => c.id !== instead);
  const mine = links(added);
  const direct = others.filter((c) => links(c).some((l) => mine.some((m) => opposed(l, m))));
  if (direct.length) return { direct, circle: [] };
  const edges = others.flatMap((c) => links(c).filter((l) => l.kind === "first").map((l) => ({ ...l, by: c })));
  for (const m of mine) {
    if (m.kind !== "first") continue;
    const path = route(m.b, m.a, edges);
    if (path) return { direct: [], circle: [...new Set(path.map((e) => e.by))] };
  }
  return { direct: [], circle: [] };
}

/** The links leading from `from` to `to`, or null. */
function route<E extends { a: string; b: string }>(from: string, to: string, edges: E[]): E[] | null {
  const came = new Map<string, E | null>([[from, null]]);
  const todo = [from];
  while (todo.length) {
    const at = todo.shift()!;
    if (at === to) {
      const path: E[] = [];
      for (let e = came.get(at); e; e = came.get(e.a)) path.unshift(e);
      return path;
    }
    for (const e of edges) {
      if (e.a === at && !came.has(e.b)) {
        came.set(e.b, e);
        todo.push(e.b);
      }
    }
  }
  return null;
}

/**
 * The present condition without what contradicts `added`: the other nodes it
 * names stay. Null when nothing is left of it.
 */
export function withoutContradiction(present: OrderingCondition, added: Order): Condition | null {
  const mine = links(added);
  const key = "nodes" in present.condition.args ? "nodes" : "node";
  const nodes = [present.condition.args[key]].flat().filter(isNodeRef);
  const left = nodes.filter((n) => !links({ owner: present.owner, condition: { ...present.condition, args: { [key]: [n] } } }).some((l) => mine.some((m) => opposed(l, m))));
  if (left.length === 0 || left.length === nodes.length) return null;
  const single = left.length === 1 ? { BeforeNodes: "BeforeNode", AfterNodes: "AfterNode" }[present.condition.type] : undefined;
  return { ...present.condition, type: single ?? present.condition.type, args: { ...present.condition.args, [key]: left } };
}

/** Two nodes an order puts the other way round from the model's arrows: `from` feeds `to`. */
export function againstArrows(schedule: Schedule, order: Order): { from: string; to: string } | null {
  const arrows = schedule.arrows ?? schedule.after;
  const edges = Object.entries(arrows).flatMap(([b, senders]) => senders.map((a) => ({ a, b })));
  if (order.condition.type === "AddEdgeTo") return null; // PsyNeuLink can't order that at all, and says so
  for (const l of links(order)) {
    if (l.kind === "first" && route(l.b, l.a, edges)) return { from: l.b, to: l.a };
    if (l.kind === "with") {
      const fed = edges.find((e) => (e.a === l.a && e.b === l.b) || (e.a === l.b && e.b === l.a));
      if (fed) return { from: fed.a, to: fed.b };
    }
  }
  return null;
}

/** An ordering condition the order PsyNeuLink worked out doesn't follow: another one won. */
export function overruled(schedule: Schedule, c: OrderingCondition): boolean {
  if (schedule.problem || schedule.mode === "EXACT_TIME") return false;
  return links(c).some((l) => {
    const a = stepOf(schedule, l.a);
    const b = stepOf(schedule, l.b);
    if (a === null || b === null) return false;
    return l.kind === "first" ? a >= b : l.kind === "with" ? a !== b : false;
  });
}

// ── Whether a node can ever run ─────────────────────────────────────────

/** A condition on one counter: which of its values satisfy it. */
interface Test {
  counter: string;
  ok: (n: number) => boolean;
  /** Past this it repeats every `every` values. */
  upTo: number;
  every: number;
}

const COUNTS: Record<string, [counter: string, test: (n: number, x: number) => boolean, scale: string]> = {
  AtPass: ["pass", (n, x) => x === n, "TRIAL"],
  BeforePass: ["pass", (n, x) => x < n, "TRIAL"],
  AfterPass: ["pass", (n, x) => x > n, "TRIAL"],
  AfterNPasses: ["pass", (n, x) => x >= n, "TRIAL"],
  EveryNPasses: ["pass", (n, x) => x % n === 0, "TRIAL"],
  AtTimeStep: ["step", (n, x) => x === n, "TRIAL"],
  BeforeTimeStep: ["step", (n, x) => x < n, "TRIAL"],
  AfterTimeStep: ["step", (n, x) => x > n, "TRIAL"],
  AfterNTimeSteps: ["step", (n, x) => x >= n, "TRIAL"],
  AtTrial: ["trial", (n, x) => x === n, "RUN"],
  BeforeTrial: ["trial", (n, x) => x < n, "RUN"],
  AfterTrial: ["trial", (n, x) => x > n, "RUN"],
  AfterNTrials: ["trial", (n, x) => x >= n, "RUN"],
  AtRun: ["run", (n, x) => x === n, "LIFE"],
  AfterRun: ["run", (n, x) => x > n, "LIFE"],
  AfterNRuns: ["run", (n, x) => x >= n, "LIFE"],
  AtNCalls: ["calls", (n, x) => x === n, "TRIAL"],
  BeforeNCalls: ["calls", (n, x) => x < n, "TRIAL"],
  AfterNCalls: ["calls", (n, x) => x >= n, "TRIAL"],
  AfterCall: ["calls", (n, x) => x > n, "TRIAL"],
};

const leaf = (type: string, n: number): Condition => ({ type, args: { n }, code: "" });
/** The ones PsyNeuLink itself builds from others. */
function opened(c: Condition): Condition {
  const n = c.args.n as number;
  const both = (...conditions: Condition[]): Condition => ({ type: "All", args: { conditions }, code: "" });
  if (c.type === "AtTrialStart") return leaf("AtPass", 0);
  if (c.type === "AtRunStart") return leaf("AtTrial", 0);
  if (c.type === "AtTrialNStart") return both(leaf("AtPass", 0), leaf("AtTrial", n));
  if (c.type === "AtRunNStart") return both(leaf("AtTrial", 0), leaf("AtRun", n));
  return c;
}

const parts = (c: Condition): Condition[] => (c.args.conditions ?? [c.args.condition]) as Condition[];
const isAll = (c: Condition) => c.type === "All" || c.type === "And";
const isAny = (c: Condition) => c.type === "Any" || c.type === "Or";
const MOST = 5000;

/** The condition as a test of one counter, or null when it looks at more, or at something else. */
function testOf(given: Condition): Test | null {
  const c = opened(given);
  const rule = COUNTS[c.type];
  if (rule) {
    const n = c.args.n;
    if (typeof n !== "number" || !Number.isInteger(n) || (c.type === "EveryNPasses" && n < 1)) return null;
    const of = isNodeRef(c.args.dependency) ? c.args.dependency.node : "";
    const every = c.type === "EveryNPasses" ? n : 1;
    return { counter: [rule[0], of, (c.args.time_scale as string) ?? rule[2]].join("|"), ok: (x) => rule[1](n, x), upTo: n + 1, every };
  }
  if (!isAll(c) && !isAny(c) && c.type !== "Not") return null;
  const tests = parts(c).map(testOf);
  if (tests.length === 0 || tests.some((t) => !t || t.counter !== tests[0]!.counter)) return null;
  return joined(tests as Test[], c.type === "Not" ? (oks) => !oks[0] : isAll(c) ? (oks) => oks.every(Boolean) : (oks) => oks.some(Boolean));
}

function joined(tests: Test[], how: (oks: boolean[]) => boolean): Test {
  return {
    counter: tests[0].counter,
    ok: (x) => how(tests.map((t) => t.ok(x))),
    upTo: Math.max(...tests.map((t) => t.upTo)),
    every: tests.reduce((m, t) => m * t.every, 1),
  };
}

/**
 * No value of its counter satisfies it. Too many to try: not known, so false.
 * `trial`: in that trial of a run, the first being 0; null: in any.
 */
function unsatisfiable(t: Test, trial: number | null): boolean {
  if (trial !== null && t.counter === "trial||RUN") return !t.ok(trial);
  const last = t.upTo + t.every;
  if (last > MOST) return false;
  for (let x = 0; x <= last; x++) if (t.ok(x)) return false;
  return true;
}

/** Conditions taken never to hold. */
type Shut = (c: Condition) => boolean;

/**
 * Whether `c` might ever hold, in that trial of a run (null: in any), when
 * only the nodes in `runs` run in it. True when it can't be told.
 */
function possible(given: Condition, runs: Set<string>, known: Set<string>, trial: number | null = null, shut?: Shut): boolean {
  const c = opened(given);
  if (shut?.(given)) return false;
  // After the first trial, a count can have come from an earlier one.
  const carried = !!trial && ((c.args.time_scale ?? "TRIAL") !== "TRIAL" || c.type === "EveryNCalls" || c.type === "JustRan");
  const may = (v: ArgValue | undefined) => carried || !isNodeRef(v) || !known.has(v.node) || runs.has(v.node);
  const many = (c.args.dependencies ?? []) as ArgValue[];
  const own = testOf(c);
  if (own && unsatisfiable(own, trial)) return false;
  switch (c.type) {
    case "Never":
      return false;
    case "AfterNCalls":
    case "AtNCalls":
    case "EveryNCalls":
      return c.args.n === 0 || may(c.args.dependency);
    case "AfterCall":
    case "JustRan":
      return may(c.args.dependency);
    case "AfterNCallsCombined":
      return c.args.n === 0 || many.length === 0 || many.some(may);
    case "AllHaveRun":
      return many.length ? many.every(may) : carried || [...known].every((n) => runs.has(n));
    case "NWhen":
      return possible(c.args.condition as Condition, runs, known, trial, shut);
    case "Any":
    case "Or":
      return parts(c).length === 0 || parts(c).some((x) => possible(x, runs, known, trial, shut));
    case "All":
    case "And": {
      if (!parts(c).every((x) => possible(x, runs, known, trial, shut))) return false;
      // Two tests of one counter that no value passes: pass 1 and pass 3.
      const by = new Map<string, Test[]>();
      for (const t of flat(c).map(testOf)) if (t) by.set(t.counter, [...(by.get(t.counter) ?? []), t]);
      return ![...by.values()].some((ts) => ts.length > 1 && unsatisfiable(joined(ts, (oks) => oks.every(Boolean)), trial));
    }
    default:
      return true;
  }
}

/** The conditions that all have to hold, through any All inside it. */
const flat = (c: Condition): Condition[] => (isAll(opened(c)) ? parts(opened(c)).flatMap(flat) : [c]);

export const knownTo = (schedule: Schedule) => new Set(schedule.nodes.filter((n) => !n.learning).map((n) => n.name));

/**
 * The nodes that can run, in that trial of a run (null: in any): start with none, and add each one those before it
 * allow. `never`: nested compositions that can't finish, so never have run.
 * `freed`: as if they had no condition.
 */
export function able(schedule: Schedule, trial: number | null = null, never: Set<string> = new Set(), freed: Set<string> = new Set(), shut?: Shut): Set<string> {
  const known = knownTo(schedule);
  const own = new Map(schedule.conditions.map((c) => [c.owner, c.condition]));
  const runs = new Set<string>();
  for (let grew = true; grew; ) {
    grew = false;
    for (const name of known) {
      if (runs.has(name) || never.has(name)) continue;
      const condition = freed.has(name) ? undefined : own.get(name);
      const can = condition
        ? possible(condition, runs, known, trial, shut)
        : !!trial || (schedule.after[name] ?? []).every((n) => !known.has(n) || runs.has(n));
      if (can) {
        runs.add(name);
        grew = true;
      }
    }
  }
  return runs;
}

/** The nodes that can never run, whatever the inputs. */
export function neverRuns(schedule: Schedule): string[] {
  const runs = able(schedule);
  return schedule.nodes.filter((n) => !n.learning && !runs.has(n.name)).map((n) => n.name);
}

/** Those of them that aren't switched off on purpose: `Never` in a model that finishes. */
export function deadNodes(schedule: Schedule): string[] {
  const off = new Set(schedule.conditions.filter((c) => c.condition.type === "Never").map((c) => c.owner));
  return neverRuns(schedule).filter((n) => !off.has(n));
}

/** Why a run can't finish: the composition at fault, and what to change in it. */
export interface NeverFinishes {
  composition: string;
  path: string[];
  /** The nodes whose conditions are the cause. */
  nodes: string[];
  /** The stopping rule itself can never be met. */
  rule: boolean;
  /** The trial that never ends, from 0. 0: no run can finish; else a run of this many can. */
  trial: number;
}

/**
 * Whether PsyNeuLink might stop the run with an error of its own, before it
 * could go on for ever: JustRan, asked before any node has run.
 */
function failsAtOnce(schedule: Schedule): boolean {
  const asks = (c: Condition): boolean => c.type === "JustRan" || ((!!c.args.conditions || !!c.args.condition) && parts(c).some(asks));
  const asking = schedule.conditions.filter((c) => asks(c.condition)).map((c) => c.owner);
  const stops = schedule.stops.some((s) => asks(s.condition));
  if (asking.length === 0 && !stops) return false;
  const first = schedule.order[0] ?? [];
  // Safe only after a first step in which something certainly runs.
  const runs = first.some((n) => !schedule.conditions.some((c) => c.owner === n));
  return !runs || stops || asking.some((n) => first.includes(n));
}

/**
 * Null, or why a run of `schedule` can't finish (#799). `trials`: how many it
 * has, where that is known; without it, why no run at all can. Only where it
 * is certain: what can't be worked out counts as possible. The server holds a
 * run to the same (`never_finishes.py`), on the model as it is built.
 */
export function neverFinishes(schedules: Schedule[], schedule: Schedule, trials = 1): NeverFinishes | null {
  const rule = trialRule(schedule);
  if (schedule.mode !== "STANDARD" || schedule.problem || !rule) return null;
  const inside = [...schedule.path, schedule.name];
  if ([schedule, ...schedules.filter((s) => inside.every((n, i) => s.path[i] === n))].some(failsAtOnce)) return null;
  const stuck = new Map<string, NeverFinishes>();
  // PyTorch runs what is inside an AutodiffComposition another way.
  if (schedule.type === "Composition") {
    for (const s of schedules) {
      const why = s.path.join("\n") === inside.join("\n") ? neverFinishes(schedules, s) : null;
      if (why) stuck.set(s.name, why);
    }
  }
  const known = knownTo(schedule);
  const at = { composition: schedule.name, path: schedule.path };
  if (!possible(rule, able(schedule, 0, new Set(stuck.keys())), known, 0)) {
    if (stuck.size > 0 && possible(rule, able(schedule, 0), known, 0)) return [...stuck.values()][0];
    return { ...at, trial: 0, ...causes(schedule, rule, known, 0) };
  }
  // A rule of its own for when a run ends may end it before a later trial.
  if (schedule.stops.some((s) => s.scale === "RUN" && !s.default)) return null;
  for (const trial of turns(schedule, trials)) {
    if (!possible(rule, able(schedule, trial), known, trial)) return { ...at, trial, ...causes(schedule, rule, known, trial) };
  }
  return null;
}

export const trialRule = (schedule: Schedule) => schedule.stops.find((s) => s.scale === "TRIAL")?.condition;

/**
 * How many trials in a row the server runs: PsyNeuLink starts counting again
 * for each set an AutodiffComposition trains on, one trial each, so it never
 * gets to a second. Each epoch of other learning starts again too.
 */
export const trialsInARow = (schedule: Schedule, trials: number) => (schedule.type === "Composition" ? trials : 1);

/**
 * The later trials in which something may be the first not to hold: a
 * condition on the trial changes only at its own number, or just after it.
 */
function turns(schedule: Schedule, trials: number): number[] {
  const out = new Set<number>();
  const look = (given: Condition) => {
    const c = opened(given);
    if (COUNTS[c.type]?.[0] === "trial" && Number.isInteger(c.args.n)) out.add(c.args.n as number).add((c.args.n as number) + 1);
    if (c.args.conditions || c.args.condition) parts(c).forEach(look);
  };
  for (const c of [...schedule.conditions, ...schedule.stops]) look(c.condition);
  return [...out].filter((t) => t > 0 && t < trials).sort((a, b) => a - b);
}

/** A trial that ends only once a value is reached, with nothing in the schedule to end it if it never is (#799). */
export interface NoLimit {
  /** What it can't end without, and the node that waits for each (null: the stopping rule). Empty: one of several. */
  needs: { owner: string | null; condition: Condition }[];
}

/**
 * Null, or what a trial of `schedule` waits for with no limit. Yellow: it runs,
 * and may well end. Said only where it is certain that nothing else can end
 * it; each case is tried on real runs (test_pass_limit.py).
 */
export function noLimit(schedules: Schedule[], schedule: Schedule): NoLimit | null {
  const rule = trialRule(schedule);
  if (schedule.type !== "Composition" || schedule.mode !== "STANDARD" || schedule.problem || !rule) return null;
  // A rule of its own for when a run ends may end it in the middle of a trial.
  if (schedule.stops.some((s) => s.scale === "RUN" && !s.default) || neverFinishes(schedules, schedule)) return null;
  const known = knownTo(schedule);
  const byValue = new Set(schedule.nodes.filter((n) => n.finishes === "value").map((n) => n.name));
  const ends = (shut: Shut) => possible(rule, able(schedule, 0, undefined, undefined, shut), known, 0, shut);
  if (ends((c) => waitsOnValue(c, byValue))) return null;
  const all: NoLimit["needs"] = [];
  const look = (owner: string | null, c: Condition) => {
    if (waitsOnValue(c, byValue)) all.push({ owner, condition: c });
    else if (c.args.conditions || c.args.condition) parts(c).forEach((x) => look(owner, x));
  };
  for (const c of schedule.conditions) if (known.has(c.owner)) look(c.owner, c.condition);
  look(null, rule);
  return { needs: all.filter((n) => !ends((c) => c === n.condition)) };
}

/** Whether only a value decides it, so nothing says it will ever hold. A parameter that counts isn't one. */
function waitsOnValue(c: Condition, byValue: Set<string>): boolean {
  if (c.type === "Threshold") return (c.args.parameter ?? "value") === "value";
  if (c.type === "WhenFinished") return isNodeRef(c.args.dependency) && byValue.has(c.args.dependency.node);
  const nodes = [c.args.dependencies].flat().filter(isNodeRef);
  if (nodes.length === 0) return false;
  if (c.type === "WhenFinishedAny") return nodes.every((n) => byValue.has(n.node));
  return c.type === "WhenFinishedAll" && nodes.some((n) => byValue.has(n.node));
}

/** What to change: the conditions that stop nodes from running, or the rule. */
function causes(schedule: Schedule, rule: Condition, known: Set<string>, trial: number): { nodes: string[]; rule: boolean } {
  if (!possible(rule, known, known, trial)) return { nodes: [], rule: true };
  const own = schedule.conditions.filter((c) => known.has(c.owner));
  // Those that can't hold whatever the others do; then those still waiting for each other.
  const freed = new Set(own.filter((c) => !possible(c.condition, known, known, trial)).map((c) => c.owner));
  const run = able(schedule, trial, undefined, freed);
  for (const c of own) if (!run.has(c.owner)) freed.add(c.owner);
  // A rule that asks for some nodes only: the ones it can't do without.
  const without = (n: string) => able(schedule, trial, undefined, new Set([...freed].filter((x) => x !== n)));
  const needed = [...freed].filter((n) => !possible(rule, without(n), known, trial));
  const named = new Set(needed.length ? needed : freed);
  return { nodes: own.map((c) => c.owner).filter((n) => named.has(n)), rule: false };
}

/** The schedule with `condition` on `owner`, to check before writing it. */
export function withCondition(schedule: Schedule, owner: string, condition: Condition): Schedule {
  const placed = { owner, ownerVar: null, source: "code" as const, line: null, editable: true, condition };
  return { ...schedule, conditions: [...schedule.conditions.filter((c) => c.owner !== owner), placed] };
}

/** The schedule with nothing on `owner`. */
export const withoutCondition = (schedule: Schedule, owner: string): Schedule => ({ ...schedule, conditions: schedule.conditions.filter((c) => c.owner !== owner) });

/** The schedule with `condition` as its rule for when a trial or a run ends, to check before writing it. */
export function withStop(schedule: Schedule, scale: string, condition: Condition): Schedule {
  return { ...schedule, stops: [...schedule.stops.filter((r) => r.scale !== scale), { scale, condition, default: false }] };
}

export const and = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** All of the model's schedules, with `after` in place of `before`. */
export const replaceSchedule = (schedules: Schedule[], before: Schedule, after: Schedule) =>
  schedules.map((s) => (s === before || (s.name === before.name && s.path.join("\n") === before.path.join("\n")) ? after : s));

// ── For the reasons in words (scheduleWhy.ts) ───────────────────────────

export const isPossible = possible;
export const isNever = (c: Condition) => opened(c).type === "Never";

/** Two conditions that have to hold together and never do. */
export interface Clash {
  parts: Condition[];
  /** Both on one number each, so their sentences can be joined. */
  plain: boolean;
  /** What "no … is both" counts; null for how often a node has run. */
  what: string | null;
}

/** The two parts of `c` that can't both hold, or null when that isn't why it can't. */
export function clash(c: Condition, trial: number | null): Clash | null {
  const tested = flat(c).map((part) => ({ part, test: testOf(part) })).filter((t): t is { part: Condition; test: Test } => !!t.test);
  for (const [i, a] of tested.entries()) {
    if (unsatisfiable(a.test, trial)) continue;
    for (const b of tested.slice(i + 1)) {
      if (a.test.counter !== b.test.counter || unsatisfiable(b.test, trial) || !unsatisfiable(joined([a.test, b.test], (oks) => oks.every(Boolean)), trial)) continue;
      const counts = a.test.counter.split("|")[0];
      return { parts: [a.part, b.part], plain: [a.part, b.part].every((p) => p.type in COUNTS), what: counts === "calls" ? null : counts };
    }
  }
  return null;
}

/**
 * The nodes `c` waits for, of those that can't run: all of them, or `either`
 * of them. `every`: it names none, so every node. Null when that isn't (all
 * of) why it can't hold.
 */
export function waitsFor(given: Condition, runs: Set<string>, known: Set<string>, trial: number | null): { nodes: string[]; either: boolean; every?: boolean } | null {
  const c = opened(given);
  const missing = [c.args.dependency, c.args.dependencies].flat().filter(isNodeRef).map((v) => v.node).filter((n) => known.has(n) && !runs.has(n));
  if (isAll(c) || isAny(c)) {
    const failing = parts(c).filter((x) => !possible(x, runs, known, trial)).map((x) => waitsFor(x, runs, known, trial));
    if (failing.length === 0 || failing.some((f) => !f)) return null;
    if (failing.length === 1) return failing[0];
    if (failing.some((f) => f!.nodes.length > 1 && f!.either !== isAny(c))) return null;
    return { nodes: [...new Set(failing.flatMap((f) => f!.nodes))], either: isAny(c) };
  }
  if (c.type === "AllHaveRun" && !missing.length) return { nodes: [...known].filter((n) => !runs.has(n)), either: false, every: true };
  if (!["AfterNCalls", "AtNCalls", "EveryNCalls", "AfterCall", "JustRan", "AfterNCallsCombined", "AllHaveRun"].includes(c.type)) return null;
  return missing.length ? { nodes: missing, either: c.type === "AfterNCallsCombined" } : null;
}

/** The nodes a condition names that its composition doesn't hold: the code has changed around it. */
export function notHeld(schedule: Schedule, c: Condition): string[] {
  const held = new Set(schedule.nodes.map((n) => n.name));
  const out = new Set<string>();
  const look = (v: ArgValue | undefined): void => {
    if (isNodeRef(v)) {
      if (!held.has(v.node)) out.add(v.node);
    } else if (Array.isArray(v)) v.forEach(look);
    else if (v && typeof v === "object" && "args" in v) Object.values(v.args).forEach(look);
  };
  Object.values(c.args).forEach(look);
  return [...out];
}
