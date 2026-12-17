/**
 * "This model can never finish" (#799): why, and what would fix it. In the Inspector, and in the Run
 * and Learn tabs, which then don't start.
 */
import { useMemo } from "react";
import { Button } from "@/components/common/Button";
import { ScheduleSign } from "@/components/common/ScheduleSign";
import { useConditionCatalog } from "@/stores/conditionCatalogStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { useModelStore } from "@/stores/modelStore";
import type { Catalog, Schedule } from "@/utils/schedule";
import { deadNodes, neverFinishes, trialsInARow, type NeverFinishes } from "@/utils/scheduleChecks";
import { explainNever, noLimitTrouble, scheduleTrouble } from "@/utils/scheduleWhy";
import { showSchedule } from "./Fixes";
import type { Px } from "./parts";
import { TroubleNote } from "./TroubleNote";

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

/** What the sign beside Run says of the whole model, what is inside it too: red or yellow, or no sign. */
function signOf(schedules: Schedule[], schedule: Schedule, why: NeverFinishes | null, catalog: Catalog | null): { kind: keyof typeof SIGN_TEXT; short: string; words: string } | null {
  if (why) return { kind: "error", short: why.trial === 0 ? "Can never finish" : `Can't get past trial ${why.trial}`, words: cantFinish(why) };
  const inside = [...schedule.path, schedule.name];
  const all = [schedule, ...schedules.filter((s) => inside.every((n, i) => s.path[i] === n))];
  const troubles = all.map((s) => ({ nodes: deadNodes(s), trouble: scheduleTrouble(schedules, s, catalog) })).filter((t) => t.trouble);
  if (troubles.length > 0) {
    const nodes = troubles.flatMap((t) => t.nodes);
    return {
      kind: "warning", short: nodes.length === 1 ? `${nodes[0]} never runs` : `${nodes.length} nodes never run`,
      words: troubles.map((t) => t.trouble!.words).join(" "),
    };
  }
  const endless = all.map((s) => noLimitTrouble(schedules, s, catalog)).find(Boolean);
  if (endless) return { kind: "warning", short: "No limit on a trial", words: endless.words.replace(/\.$/, "") };
  return null; // a condition is nothing to attend to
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
      onClick={() => showSchedule(schedule)}
    >
      <ScheduleSign kind={sign.kind} size={16} />
      {sign.short}
    </Button>
  );
}

const SIGN_TEXT = { error: "var(--pnv-danger)", warning: "var(--pnv-warning-text)" };

/** Its heading, also what the button and the sign beside it say. */
export const cantFinish = (why: NeverFinishes) => (why.trial === 0 ? CANT_FINISH : `This run can't get past trial ${why.trial}`);

/** The box in the tabs that run it. `onFirst`: leave only so many trials, where the tab can. */
export function RunRefusal({ composition, why, trials, onFirst }: {
  composition: string | null | undefined; why: NeverFinishes | null; trials: number | null; onFirst?: (trials: number) => void;
}) {
  const schedules = useModelStore((s) => s.schedules);
  const catalog = useConditionCatalog();
  const schedule = scheduleNamed(schedules, composition);
  if (!schedule || !why) return null;
  return (
    <TroubleNote alert testId="never-finishes" trouble={explainNever(schedules, schedule, why, catalog, trialsInARow(schedule, trials ?? 1))} fontPx={(n) => n}>
      {why.trial === 0 ? <div>You can go on editing and saving. It can be run once this is fixed.</div> : (
        <div>
          It has {trials} trials, and can be run with {why.trial === 1 ? "one" : `up to ${why.trial}`}.
          {onFirst && (
            <span style={{ display: "flex", margin: "3px 0" }}>
              <Button kind="small" size="line" data-testid="never-finishes-first" onClick={() => onFirst(why.trial)}>
                {why.trial === 1 ? "Keep only the first trial" : `Keep only the first ${why.trial} trials`}
              </Button>
            </span>
          )}
        </div>
      )}
    </TroubleNote>
  );
}

/** In the Inspector: only what stops every run, as it doesn't know of one. */
export function NeverFinishesBox({ schedule, fontPx }: { schedule: Schedule; fontPx: Px }) {
  const schedules = useModelStore((s) => s.schedules);
  const catalog = useConditionCatalog();
  const why = neverFinishes(schedules, schedule);
  return why && <TroubleNote testId="never-finishes" trouble={explainNever(schedules, schedule, why, catalog)} fontPx={fontPx} />;
}
