/**
 * "This model can never finish" (#799): the nodes and conditions that cause
 * it, each with a way to show or remove it. In the Inspector, and in the Run
 * and Learn tabs, which then don't start.
 */
import { useMemo } from "react";
import { Button } from "@/components/common/Button";
import { ScheduleSign, type SignKind } from "@/components/common/ScheduleSign";
import { useConditionCatalog } from "@/stores/conditionCatalogStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { useModelStore } from "@/stores/modelStore";
import { useScheduleFocus } from "@/stores/scheduleFocusStore";
import { graphNodeFor, isNodeRef, partsText, sentence, stopSentence, type Catalog, type Schedule } from "@/utils/schedule";
import { and, deadNodes, neverFinishes, noLimit, scheduleTrouble, trialsInARow, type NeverFinishes, type NoLimit } from "@/utils/scheduleChecks";
import { orNotify, removeCondition, setStop } from "@/utils/scheduleEdits";
import { Says, ShowInCode, type Px } from "./parts";

export const CANT_FINISH = "This model can never finish";

/** The composition as the Run and Learn tabs name it. */
const scheduleNamed = (schedules: Schedule[], name: string | null | undefined) =>
  schedules.find((s) => s.name === name) ?? schedules.find((s) => s.varName === name);

/**
 * How many trials inputs make, as PsyNeuLink counts them: a single one is
 * given to every trial. Null where the lengths differ: PsyNeuLink decides.
 */
export function trialsOf(inputs: Record<string, readonly unknown[]>): number | null {
  const lengths = new Set(Object.values(inputs).map((t) => t.length).filter((n) => n !== 1));
  return lengths.size === 0 ? 1 : lengths.size === 1 ? [...lengths][0] : null;
}

/**
 * Why a run of this composition with so many trials can't finish, or null.
 * `trials` null: not known, so only what stops every run.
 */
export function whyNeverFinishes(schedules: Schedule[], composition: string | null | undefined, trials: number | null): NeverFinishes | null {
  const schedule = scheduleNamed(schedules, composition);
  return schedule ? neverFinishes(schedules, schedule, trialsInARow(schedule, trials ?? 1)) : null;
}

export function useNeverFinishes(composition: string | null | undefined, trials: number | null): NeverFinishes | null {
  const schedules = useModelStore((s) => s.schedules);
  return useMemo(() => whyNeverFinishes(schedules, composition, trials), [schedules, composition, trials]);
}

/** Says why a run wasn't started, where something other than the tab's own button asked for it. */
export function notStarted(why: NeverFinishes, what: "run" | "learn") {
  useNotificationStore.getState().addNotification(
    "error",
    `${cantFinish(why)}, so ${what === "run" ? "it wasn't run. The Run" : "learning wasn't started. The Learn"} tab says why.`,
    { key: "never-finishes" },
  );
}

/** "This trial has no limit. It ends only when DECISION's value is at least 5." */
export function noLimitWords({ needs }: NoLimit, catalog: Catalog | null): string {
  const says = needs.map(({ owner, condition: c }) =>
    c.type === "WhenFinished" && isNodeRef(c.args.dependency)
      ? `when ${c.args.dependency.node} reaches its threshold`
      : partsText(sentence(c, catalog, { owner: owner ?? undefined })));
  return `This trial has no limit. It ends only ${says.length ? and([...new Set(says)]) : "when a value is reached, and no one can say that it will be"}.`;
}

/** What the sign beside Run says of the whole model, what is inside it too: the worst there is. */
function signOf(schedules: Schedule[], schedule: Schedule, why: NeverFinishes | null, catalog: Catalog | null): { kind: SignKind; short: string; words: string } | null {
  if (why) return { kind: "error", short: why.trial === 0 ? "Can never finish" : `Can't get past trial ${why.trial}`, words: cantFinish(why) };
  const inside = [...schedule.path, schedule.name];
  const all = [schedule, ...schedules.filter((s) => inside.every((n, i) => s.path[i] === n))];
  const troubles = all.map((s) => ({ nodes: deadNodes(s), trouble: scheduleTrouble(schedules, s) })).filter((t) => t.trouble);
  if (troubles.length > 0) {
    const nodes = troubles.flatMap((t) => t.nodes);
    return {
      kind: "warning", short: nodes.length === 1 ? `${nodes[0]} never runs` : `${nodes.length} nodes never run`,
      words: troubles.map((t) => t.trouble!.words).join(" "),
    };
  }
  const endless = all.map((s) => noLimit(schedules, s)).find(Boolean);
  if (endless) return { kind: "warning", short: "No limit on a trial", words: noLimitWords(endless, catalog).replace(/\.$/, "") };
  const n = all.reduce((sum, s) => sum + new Set([...s.conditions, ...s.ordering].map((c) => c.owner)).size, 0);
  return n === 0 ? null : {
    kind: "condition", short: n === 1 ? "1 condition" : `${n} conditions`,
    words: `${n === 1 ? "1 node has a condition" : `${n} nodes have conditions`} on when ${n === 1 ? "it runs" : "they run"}`,
  };
}

/** The sign beside Run and Start Learning, with its words; a click opens the model's schedule. */
export function RunSign({ composition, why, testId }: { composition: string | null | undefined; why: NeverFinishes | null; testId: string }) {
  const schedules = useModelStore((s) => s.schedules);
  const schedule = scheduleNamed(schedules, composition);
  const catalog = useConditionCatalog();
  const sign = useMemo(() => schedule && signOf(schedules, schedule, why, catalog), [schedules, schedule, why, catalog]);
  if (!sign || !schedule) return null;
  return (
    <Button
      kind="link" data-testid={testId} data-kind={sign.kind}
      aria-label={`${sign.words}. Show the schedule`} data-tip={`${sign.words}. Click for the schedule`}
      style={{ display: "inline-flex", gap: 5, alignItems: "center", whiteSpace: "nowrap", fontSize: "var(--pnv-fs-12)", color: SIGN_TEXT[sign.kind] }}
      onClick={() => {
        const { nodes, setSelectedNodeId } = useModelStore.getState();
        setSelectedNodeId(schedule.path.length ? graphNodeFor(nodes, schedule.name, schedule.varName)?.id ?? null : null);
        useScheduleFocus.getState().show(null);
      }}
    >
      <ScheduleSign kind={sign.kind} size={16} />
      {sign.short}
    </Button>
  );
}

const SIGN_TEXT: Record<SignKind, string> = {
  error: "var(--pnv-danger)", warning: "var(--pnv-warning-text)", condition: "var(--pnv-text-secondary)",
};

/** Its heading, also what the button and the sign beside it say. */
export const cantFinish = (why: NeverFinishes) => (why.trial === 0 ? CANT_FINISH : `This model can't get past trial ${why.trial}`);

/** The box in the tabs that run it. */
export function RunRefusal({ composition, why, trials }: { composition: string | null | undefined; why: NeverFinishes | null; trials: number | null }) {
  const schedule = useModelStore((s) => scheduleNamed(s.schedules, composition));
  return schedule && why ? <Box schedule={schedule} why={why} trials={trials} fontPx={(n) => n} running /> : null;
}

/** In the Inspector: only what stops every run, as it doesn't know of one. */
export function NeverFinishesBox({ schedule, fontPx }: { schedule: Schedule; fontPx: Px }) {
  const schedules = useModelStore((s) => s.schedules);
  const why = neverFinishes(schedules, schedule);
  return why && <Box schedule={schedule} why={why} trials={null} fontPx={fontPx} />;
}

function Box({ schedule, why, trials, fontPx: s, running = false }: { schedule: Schedule; why: NeverFinishes; trials: number | null; fontPx: Px; running?: boolean }) {
  const at = useModelStore((st) => st.schedules.find((x) => x.name === why.composition && x.path.join("\n") === why.path.join("\n"))) ?? schedule;
  return (
    <div
      role={running ? "alert" : undefined} data-testid="never-finishes"
      style={{
        padding: 8, margin: "4px 0 8px", borderRadius: 4, fontSize: s(12), lineHeight: 1.5,
        background: "var(--pnv-danger-tint)", border: "1px solid var(--pnv-danger-border)", color: "var(--pnv-text-body)",
      }}
    >
      <div data-testid="never-finishes-title" style={{ display: "flex", gap: 6, alignItems: "center", fontWeight: 600, color: "var(--pnv-danger)" }}>
        <ScheduleSign kind="error" size={16} style={{ flexShrink: 0 }} />
        {schedule.path.length > 0 ? `${schedule.name} can never finish` : cantFinish(why)}{why.trial > 0 && trials ? `, and there are ${trials}` : ""}
      </div>
      <Causes why={why} at={at} fontPx={s} />
      <div>
        {why.trial === 0 ? "You can edit and save it as ever. It can be run once this is changed."
          : `It can be run with ${why.trial === 1 ? "one trial" : `up to ${why.trial} trials`}, or once this is changed.`}
      </div>
    </div>
  );
}

function Causes({ why, at, fontPx: s }: { why: NeverFinishes; at: Schedule; fontPx: Px }) {
  const catalog = useConditionCatalog();
  const where = why.path.length > 0 ? ` of ${at.name}` : "";
  const rule = at.stops.find((r) => r.scale === "TRIAL");
  if (why.rule) {
    return (
      <div data-testid="never-finishes-rule">
        The rule that ends a trial{where} can never be met{why.trial > 0 ? ` in trial ${why.trial + 1}` : ""}: {rule && partsText(stopSentence(rule, catalog))}.
        <div style={{ display: "flex", gap: 6, margin: "2px 0 4px" }}>
          <ShowInCode line={at.stopsLine} label="when it stops" />
          {at.stopsEditable && (
            <Button kind="small" size="line" data-testid="never-finishes-default" onClick={() => void orNotify(setStop(at, "TRIAL", null))}>Use the default rule</Button>
          )}
        </div>
      </div>
    );
  }
  const causes = at.conditions.filter((c) => why.nodes.includes(c.owner));
  return (
    <div>
      {/* "can't run in it": true of a node that never runs, too. */}
      {why.trial > 0 ? `Trial ${why.trial + 1}` : "The first trial"}{where} waits for {causes.length === 1 ? "a node that can't run in it" : "nodes that can't run in it"}:
      <ul style={{ margin: "2px 0 4px", paddingLeft: 18 }}>
        {causes.map((c) => (
          <li key={c.owner} data-testid="never-finishes-cause">
            <strong>{c.owner}</strong> runs <Says condition={c.condition} owner={c.owner} fontPx={s} plain />
            <div style={{ display: "flex", gap: 6, margin: "2px 0 4px" }}>
              <Button
                kind="small" size="line" data-testid="never-finishes-show" aria-label={`Show the condition on ${c.owner}`}
                onClick={() => {
                  const { nodes, setSelectedNodeId } = useModelStore.getState();
                  const node = graphNodeFor(nodes, c.owner, c.ownerVar);
                  if (node) setSelectedNodeId(node.id);
                  useScheduleFocus.getState().show(node ? c.owner : null);
                }}
              >
                Show
              </Button>
              {c.editable
                ? <Button kind="small" size="line" data-testid="never-finishes-remove" aria-label={`Remove the condition on ${c.owner}`} onClick={() => void orNotify(removeCondition(at, c))}>Remove condition</Button>
                : <ShowInCode line={c.line} label={`the condition on ${c.owner}`} />}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
