/** The buttons after a message about the schedule (#799): each one is a single change, with a single Undo. */
import { Button } from "@/components/common/Button";
import { useModelStore } from "@/stores/modelStore";
import { useScheduleFocus } from "@/stores/scheduleFocusStore";
import { graphNodeFor, type Schedule } from "@/utils/schedule";
import type { Fix } from "@/utils/scheduleWhy";
import { orNotify, removeCondition, setCondition, setStop } from "@/utils/scheduleEdits";
import { ShowInCode } from "./parts";

/** Select the node and open its Scheduling section. */
function showNode(schedule: Schedule, owner: string) {
  const { nodes, setSelectedNodeId } = useModelStore.getState();
  const varName = schedule.nodes.find((n) => n.name === owner)?.varName ?? null;
  const node = graphNodeFor(nodes, owner, varName);
  if (node) setSelectedNodeId(node.id);
  useScheduleFocus.getState().show(node ? owner : null);
}

/** Open a schedule's own section, with the form for when a trial ends when `change`. */
export function showSchedule(schedule: Schedule, change = false, limit = false) {
  const { nodes, setSelectedNodeId } = useModelStore.getState();
  setSelectedNodeId(schedule.path.length ? graphNodeFor(nodes, schedule.name, schedule.varName)?.id ?? null : null);
  useScheduleFocus.getState().show(null, change ? [...schedule.path, schedule.name].join("\n") : null, limit);
}

function act(schedule: Schedule, fix: Fix) {
  switch (fix.kind) {
    case "show": return showNode(schedule, fix.owner);
    case "stop": return showSchedule(schedule, true);
    case "limit": return showSchedule(schedule, true, true);
    case "default": return void orNotify(setStop(schedule, "TRIAL", null));
    case "remove":
    case "change": {
      const c = schedule.conditions.find((x) => x.owner === fix.owner);
      if (!c) return;
      if (!("spec" in fix)) return void orNotify(removeCondition(schedule, c));
      return void orNotify(setCondition(schedule, { name: c.owner, varName: c.ownerVar ?? "" }, fix.spec, false));
    }
  }
}

export function Fixes({ schedule, fixes, about }: { schedule: Schedule; fixes: Fix[]; about: string | null }) {
  if (fixes.length === 0) return null;
  return (
    <span data-testid="schedule-fixes" style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "3px 0" }}>
      {fixes.map((fix) =>
        fix.kind === "code" ? <ShowInCode key={fix.words} line={fix.line} label={fix.words} /> : (
          <Button
            key={fix.words} kind="small" size="line" data-testid={`schedule-fix-${fix.kind}`}
            aria-label={about && fix.kind !== "show" && fix.kind !== "stop" && !fix.words.includes(about) ? `${fix.words}, on ${about}` : undefined}
            onClick={() => act(schedule, fix)}
          >
            {fix.words}
          </Button>
        ))}
    </span>
  );
}
