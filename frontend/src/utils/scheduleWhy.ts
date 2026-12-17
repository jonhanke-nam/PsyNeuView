/**
 * What is certain to go wrong with a schedule, in words (#799): what happens,
 * why, naming the nodes and conditions, and what would fix it. For the
 * Inspector, the signs, the Run and Learn tabs, and the question asked before
 * a condition is added.
 *
 * What is certain is worked out in scheduleChecks.ts. Where the reason is not
 * one of those below, the condition is shown and nothing is guessed. A fix is
 * offered only if it makes that trouble go away; each kind of message, and
 * each fix, is tried on real runs in e2e/never-finishes-why.spec.ts.
 */
import { isNodeRef, lines, mentions, partsText, sentence, stopStart, type Catalog, type Condition, type ConditionSpec, type Schedule } from "./schedule";
import {
  able, and, clash, isNever, isPossible, knownTo, neverFinishes, neverRuns, noLimit, replaceSchedule, trialRule, waitsFor, withCondition, withoutCondition,
  type NeverFinishes,
} from "./scheduleChecks";

export type Fix =
  | { kind: "remove" | "show"; owner: string; words: string }
  /** The node's condition, changed. */
  | { kind: "change"; owner: string; spec: ConditionSpec; words: string }
  /** `limit`: the rule as it is, or a number of passes, whichever comes first. */
  | { kind: "stop" | "default" | "limit"; words: string }
  | { kind: "code"; line: number | null; words: string };

export interface Cause {
  /** Null: the stopping rule. */
  owner: string | null;
  /** "B never runs." Left out where `why` says it. */
  head?: string;
  why: string;
  fixes: Fix[];
}

/** Red: the model, or this run of it, can't finish, so it isn't run. Yellow: a node never runs. */
export interface Trouble {
  level: "error" | "warning";
  /** What happens. */
  head: string;
  /** Why, before the causes: what the trial waits for. */
  intro?: string;
  causes: Cause[];
  /** Whose schedule the causes are in: this one, or one inside it. */
  schedule: Schedule;
  /** What happens and why, on one line. */
  words: string;
}

const made = (t: Omit<Trouble, "words">): Trouble => ({
  ...t, words: [t.head, t.intro, ...t.causes.flatMap((c) => [c.head === t.head ? "" : c.head, c.why])].filter(Boolean).join(" "),
});

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
/** The first trial is trial 0 to a condition: in words, so the two can't be mixed up. */
const ordinal = (trial: number) => ORDINALS[trial] ?? `${trial + 1}th`;

export const modelName = (s: Schedule) => (s.path.length > 0 ? s.name : "this model");
const capital = (t: string) => t[0].toUpperCase() + t.slice(1);

interface Found {
  text: string;
  /** The node whose condition is the cause. */
  root: string;
  /** The nodes that wait for each other, where that is why. */
  ring?: string[];
  /** Where the cause is another node's: only that it waits. */
  waits?: string;
}

/** One schedule's words. `trial`: the one that never ends; null: whatever trial. */
class Reasons {
  readonly known: Set<string>;
  readonly own: Map<string, Condition>;

  constructor(readonly schedule: Schedule, readonly catalog: Catalog | null) {
    this.known = knownTo(schedule);
    this.own = new Map(schedule.conditions.map((c) => [c.owner, c.condition]));
  }

  says = (c: Condition, owner?: string) => partsText(sentence(c, this.catalog, { owner }));

  /** "only after C has run 1 time" */
  only = (c: Condition, owner?: string) => `only ${this.says(c, owner).replace(/^only /, "")}`;

  /** "A trial ends only when every node has run" */
  rule(): string {
    const whose = this.schedule.path.length > 0 ? ` of ${this.schedule.name}` : "";
    return `${partsText(stopStart("TRIAL")).trim().replace("trial", `trial${whose}`)} ${this.only(trialRule(this.schedule)!)}`;
  }

  /** Whether the rule asks for this node by itself, not by way of another. */
  ruleNames(owner: string): boolean {
    const rule = trialRule(this.schedule)!;
    return mentions(rule, owner) || (rule.type === "AllHaveRun" && ((rule.args.dependencies ?? []) as unknown[]).length === 0);
  }

  /** "has to run on pass 1 and on pass 3 of each trial at once, and no pass is both"; null when that isn't why. */
  both(c: Condition, verb: string, trial: number | null): string | null {
    const found = clash(c, trial);
    if (!found) return null;
    const [a, b] = found.parts.map((p) => this.says(p));
    if (!found.plain) return `${verb} when both of these are true, and they never are at once: ${a}; ${b}`;
    const end = / of each \w+$/.exec(b)?.[0];
    const first = end && a.endsWith(end) ? a.slice(0, -end.length) : a;
    return `${verb} ${first} and ${b} at once, and ${found.what ? `no ${found.what} is both` : "it can't be both"}`;
  }

  /** The nodes of `from`'s ring, in the order they wait, or null when it is in none. */
  ring(from: string, trial: number | null): string[] | null {
    const path = [from];
    for (;;) {
      const next = this.waits(path[path.length - 1], trial);
      if (!next || (next.either && next.nodes.length > 1)) return null;
      if (next.nodes.includes(from)) return path;
      const on = next.nodes.find((n) => !path.includes(n));
      if (!on) return null;
      path.push(on);
    }
  }

  /** The nodes it waits for that can't run. */
  waits(owner: string, trial: number | null): { nodes: string[]; either: boolean; every?: boolean } | null {
    const runs = able(this.schedule, trial);
    const c = this.own.get(owner);
    if (c) return isPossible(c, this.known, this.known, trial) ? waitsFor(c, runs, this.known, trial) : null;
    const nodes = (this.schedule.after[owner] ?? []).filter((n) => this.known.has(n) && !runs.has(n));
    return nodes.length ? { nodes, either: false } : null;
  }

  ringWords(ring: string[]): string {
    if (ring.length === 1) {
      return this.waits(ring[0], null)?.every
        ? `${ring[0]} waits for every node to run, itself included, so it can't start.`
        : `${ring[0]} waits for itself to run, so it can't start.`;
    }
    const each = ring.map((n, i) => `${n} waits for ${ring[(i + 1) % ring.length]}`);
    return `${each.slice(0, -1).join(", ")}, and ${each[each.length - 1]}, so ${ring.length === 2 ? "neither" : "none of them"} can start.`;
  }

  /** Why `owner` can't run, as a sentence about `it` ("It", or its name); and where the cause is. */
  why(owner: string, it: string, trial: number | null): Found {
    const c = this.own.get(owner);
    const at = { root: owner };
    if (c?.type === "Never") return { ...at, text: `${it} is set never to run.` };
    if (c && !isPossible(c, this.known, this.known, trial)) {
      const both = this.both(c, "has to run", trial);
      if (trial !== null && isPossible(c, this.known, this.known, null)) return { ...at, text: `${it} ${this.notInTrial(c, owner, trial)}` };
      return { ...at, text: both ? `${it} ${both}.` : `${it} runs ${this.only(c, owner)}, and that can't happen.` };
    }
    const ring = this.ring(owner, trial);
    if (ring) return { ...at, ring, text: this.ringWords(ring) };
    const next = this.waits(owner, trial);
    if (!next) return { ...at, text: `${it} runs ${c ? this.only(c, owner) : "only after the nodes before it"}, and that can't happen.` };
    const verb = trial === null ? "never runs" : `can't run in the ${ordinal(trial)} trial`;
    if (next.either && next.nodes.length > 1) {
      return { ...at, text: `${it} waits for ${next.nodes.slice(0, -1).join(", ")} or ${next.nodes[next.nodes.length - 1]}, and ${next.nodes.length === 2 ? "neither" : "none of them"} ${trial === null ? "ever runs" : `can run in the ${ordinal(trial)} trial`}.` };
    }
    // Along what it waits for, to where the cause is.
    const path = [next.nodes[0]];
    for (;;) {
      const last = path[path.length - 1];
      const more = this.ring(last, trial) ? null : this.waits(last, trial);
      if (!more || (more.either && more.nodes.length > 1) || path.includes(more.nodes[0])) break;
      path.push(more.nodes[0]);
    }
    const root = path[path.length - 1];
    const steps = [it, ...path.slice(0, -1)].map((n, i) => `${n} waits for ${path[i]}`);
    const { text } = this.why(root, "it", trial);
    const because = this.own.get(root)?.type === "Never" ? "is set never to run." : `${verb} because ${text}`;
    return { root, waits: `${steps[0]}.`, text: `${steps.join(", ")}, and ${root} ${because}` };
  }

  /** A node whose condition is on the trial: what it does instead, and that the trial waits for it. */
  notInTrial(c: Condition, owner: string, trial: number): string {
    if (trial === 0) return `waits for the first trial to end, and the first trial waits for ${owner}.`;
    const first = ["AtTrial", "AtRunStart", "BeforeTrial"].includes(c.type) && isPossible(c, this.known, this.known, 0);
    if (first) return `runs only in the first ${trial === 1 ? "trial" : `${trial} trials`}, and the ${ordinal(trial)} waits for it.`;
    return `can't run in the ${ordinal(trial)} trial, and that trial waits for it.`;
  }
}

/** The fixes that would do it, the clearest first. `gone`: whether the trouble is, with that schedule instead. */
function fixesFor(r: Reasons, owner: string, why: Found, red: boolean, trial: number | null, gone: (after: Schedule) => boolean): Fix[] {
  const { schedule } = r;
  const out: Fix[] = [];
  const placed = (n: string) => schedule.conditions.find((c) => c.owner === n);
  const own = placed(owner);
  const changed = (spec: Condition) => gone(withCondition(schedule, owner, spec));
  if (why.root !== owner) {
    if (placed(why.root)) out.push({ kind: "show", owner: why.root, words: `Show ${why.root}` });
  } else if (why.ring) {
    for (const n of why.ring) {
      const c = placed(n);
      if (!c) continue;
      if (!c.editable) out.push({ kind: "code", line: c.line, words: `the condition on ${n}` });
      else if (gone(withoutCondition(schedule, n))) out.push({ kind: "remove", owner: n, words: `Remove the condition on ${n}` });
    }
  } else if (own && !own.editable) out.push({ kind: "code", line: own.line, words: `the condition on ${owner}` });
  else if (own) {
    const c = own.condition;
    const { how, parts } = lines(c);
    const found = how === "All" ? clash(c, trial) : null;
    if (found) {
      const any: Condition = { ...c, type: "Any" };
      if (changed(any)) {
        out.push({ kind: "change", owner, words: "Change “all” to “any”", spec: { type: "Any", args: { conditions: parts.map((_, i) => ({ keep: [i] })) } } });
      }
      for (const part of found.parts) {
        const i = parts.indexOf(part);
        const left = parts.filter((_, j) => j !== i);
        const spec = (list: Condition[]): ConditionSpec => (list.length === 1 ? { keep: [parts.indexOf(list[0])] } : { type: "All", args: { conditions: list.map((x) => ({ keep: [parts.indexOf(x)] })) } });
        if (i < 0 || !changed(left.length === 1 ? left[0] : { ...c, args: { conditions: left } })) continue;
        out.push({ kind: "change", owner, words: `Remove “${r.says(part, owner)}”`, spec: spec(left) });
      }
    }
    if (out.length === 0 && gone(withoutCondition(schedule, owner))) out.push({ kind: "remove", owner, words: "Remove the condition" });
  }
  if (red) out.push(...stopFixes(r));
  return out;
}

const stopFixes = ({ schedule }: Pick<Reasons, "schedule">): Fix[] =>
  schedule.stopsEditable ? [{ kind: "stop", words: "Change when a trial ends…" }] : [{ kind: "code", line: schedule.stopsLine, words: "when it stops" }];

/** Why a run of `schedule` can't finish, as `neverFinishes` found it: about the model. */
const same = (a: Schedule, b: Schedule) => a.name === b.name && a.path.join("\n") === b.path.join("\n");
/** Whether a change takes `n` out of what keeps the model from finishing, and puts nothing new in. */
const helps = (was: NeverFinishes, now: NeverFinishes | null, n: string) =>
  !now || (!now.rule && now.trial === was.trial && now.composition === was.composition && !now.nodes.includes(n) && now.nodes.every((x) => was.nodes.includes(x)));

export function explainNever(schedules: Schedule[], schedule: Schedule, why: NeverFinishes, catalog: Catalog | null, trials = 1): Trouble {
  const at = schedules.find((s) => s.name === why.composition && s.path.join("\n") === why.path.join("\n")) ?? schedule;
  const r = new Reasons(at, catalog);
  const own = same(at, schedule);
  const name = capital(modelName(schedule));
  const head = why.trial === 0 ? `${name} can never finish.` : `This run can't get past trial ${why.trial}.`;
  const after = (changed: Schedule) => neverFinishes(replaceSchedule(schedules, at, changed), own ? changed : schedule, trials);
  const inside = own ? "" : `${at.name}, inside it, can never finish. `;
  if (why.rule) {
    const fixes = stopFixes(r);
    const plain = { ...at, stops: at.stops.map((s) => (s.scale === "TRIAL" ? { ...s, condition: { type: "AllHaveRun", args: {}, code: "" }, default: true } : s)) };
    if (at.stopsEditable && !after(plain)) fixes.unshift({ kind: "default", words: "Use the default rule" });
    return made({ level: "error", head, schedule: at, causes: [{ owner: null, why: inside + ruleWhy(r, why.trial), fixes }] });
  }
  const never = new Set(neverRuns(at));
  const said = new Set<string>();
  const causes = why.nodes.flatMap((n): Cause[] => {
    if (said.has(n)) return [];
    const trial = never.has(n) ? null : why.trial;
    const found = r.why(n, n, trial);
    for (const x of found.ring ?? []) said.add(x);
    const gone = (changed: Schedule) => helps(why, after(changed), n);
    return [{ owner: n, why: `${r.ruleNames(n) || (found.ring ?? []).some((x) => r.ruleNames(x)) ? "" : `That waits for ${n}. `}${found.text}`, fixes: fixesFor(r, n, found, false, trial, gone) }];
  });
  const byWay = causes.some((c) => c.why.startsWith("That waits"));
  if (why.trial === 0 || !at.stopsEditable) causes[causes.length - 1]?.fixes.push(...stopFixes(r));
  return made({ level: "error", head, intro: why.trial === 0 || byWay ? `${inside}${r.rule()}.` : undefined, schedule: at, causes });
}

function ruleWhy(r: Reasons, trial: number): string {
  const rule = trialRule(r.schedule)!;
  if (isNever(rule)) return "The rule for when a trial ends is set to Never, so no trial ever ends.";
  const whose = r.schedule.path.length > 0 ? ` of ${r.schedule.name}` : "";
  const both = r.both(rule, "has to end", null);
  if (both) return `A trial${whose} ${both}.`;
  const later = isPossible(rule, r.known, r.known, null);
  return `${r.rule()}, and that can't happen${later ? ` in the ${ordinal(trial)} trial` : ""}.`;
}

/**
 * About `owner`, or about the whole schedule without one. Null when there is
 * nothing certain to say. `schedules`: all of the model's, for what is nested
 * in this one.
 */
export function scheduleTrouble(schedules: Schedule[], schedule: Schedule, catalog: Catalog | null, owner?: string): Trouble | null {
  const why = neverFinishes(schedules, schedule);
  if (why && !owner) return explainNever(schedules, schedule, why, catalog);
  const never = neverRuns(schedule);
  const here = why && why.composition === schedule.name && why.path.join("\n") === schedule.path.join("\n") && !why.rule ? why : null;
  const finishes = (changed: Schedule) => neverFinishes(replaceSchedule(schedules, schedule, changed), changed);
  const r = new Reasons(schedule, catalog);
  const own = (n: string) => r.own.get(n)?.type;
  const about = owner ? [owner] : never;
  if (about.length === 0 || (owner && !never.includes(owner) && !here?.nodes.includes(owner))) return null;
  // `Never` with a stopping rule of its own is a way to switch a node off.
  if (!here && about.every((n) => own(n) === "Never")) return null;
  if (owner && here && !never.includes(owner)) {
    const found = r.why(owner, owner, 0);
    const gone = (changed: Schedule) => helps(here, finishes(changed), owner);
    return made({
      level: "error", head: `${capital(modelName(schedule))} can never finish.`, intro: `${r.rule()}.`, schedule,
      causes: [{ owner, why: `${r.ruleNames(owner) ? "" : `That waits for ${owner}. `}${found.text}`, fixes: fixesFor(r, owner, found, true, 0, gone) }],
    });
  }
  const causes = about.filter((n) => owner || own(n) !== "Never").map((n): Cause & { red: boolean } => {
    const found = r.why(n, "It", null);
    const red = !!here && (here.nodes.includes(n) || r.ruleNames(n));
    const off = own(n) === "Never";
    // Several at once: the one it waits for has its own line.
    const text = !owner && found.waits && about.includes(found.root) ? found.waits : found.text;
    const end = red ? `${r.rule()}${r.ruleNames(n) ? "" : `, and that waits for ${n}`}, so ${modelName(schedule)} can never finish.` : "";
    const gone = (changed: Schedule) => !neverRuns(changed).includes(n) && (here ? helps(here, finishes(changed), n) : !finishes(changed));
    return {
      owner: n, red, head: off ? `${n} is set never to run.` : `${n} never runs.`, why: [off ? "" : text, end].filter(Boolean).join(" "),
      fixes: fixesFor(r, n, found, red, null, gone),
    };
  });
  if (causes.length === 0) return null;
  return made({
    level: causes.some((c) => c.red) ? "error" : "warning", schedule, causes,
    head: causes.length === 1 ? causes[0].head! : `${and(causes.map((c) => c.owner!))} never run.`,
  });
}

/**
 * A trial that ends only once a value is reached, if it ever is (#799): about
 * the schedule, or about `owner`, where it is the one that waits. Yellow: it
 * can be run, and may well end.
 */
export function noLimitTrouble(schedules: Schedule[], schedule: Schedule, catalog: Catalog | null, owner?: string): Trouble | null {
  const found = noLimit(schedules, schedule);
  if (!found || (owner && !found.needs.some((n) => n.owner === owner))) return null;
  const says = found.needs.map(({ owner: of, condition: c }) =>
    c.type === "WhenFinished" && isNodeRef(c.args.dependency)
      ? `when ${c.args.dependency.node} reaches its threshold`
      : partsText(sentence(c, catalog, { owner: of ?? undefined })));
  const why = `It ends only ${says.length ? and([...new Set(says)]) : "when a value is reached, and nothing says that it will be"}.`;
  const fix: Fix = schedule.stopsEditable ? { kind: "limit", words: "Add a limit…" } : { kind: "code", line: schedule.stopsLine, words: "when it stops" };
  return made({ level: "warning", head: "This trial has no limit.", schedule, causes: [{ owner: null, why, fixes: [fix] }] });
}

/**
 * A run that was stopped in a trial (#799): what happened, and why the trial didn't end, as far as the
 * schedule says. `current`: the model is the one that ran; a changed one can't tell why.
 */
export function whyStopped(
  schedules: Schedule[], stopped: { message: string; composition?: string | null }, catalog: Catalog | null, current: boolean,
): Trouble | null {
  const schedule = schedules.find((s) => s.name === stopped.composition);
  if (!schedule) return null;
  const endless = current ? noLimitTrouble(schedules, schedule, catalog)?.causes : undefined;
  const causes = !current ? [] : endless?.map((c) => ({ ...c, why: c.why.replace(/^It /, "The trial ") })) ?? [{ owner: null, why: "", fixes: stopFixes({ schedule }) }];
  return made({ level: "warning", head: stopped.message, schedule, causes });
}

/** The trouble a change to `owner`'s condition (or the stopping rule) would make. Null when it was there before. */
export function newTrouble(schedules: Schedule[], before: Schedule, after: Schedule, catalog: Catalog | null, owner?: string): Trouble | null {
  const all = replaceSchedule(schedules, before, after);
  const was = scheduleTrouble(schedules, before, catalog, owner);
  const now = scheduleTrouble(all, after, catalog, owner) ?? (neverFinishes(all, after) && !neverFinishes(schedules, before) ? scheduleTrouble(all, after, catalog) : null);
  return now && now.words !== was?.words ? now : null;
}
