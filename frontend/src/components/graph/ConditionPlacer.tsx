/**
 * A condition from the Components panel, on its node (#770, step C, picture
 * 3): "After which node should RESPONSE run?", answered by a click on that
 * node or from the list, with any number beside it. The fields, the sentence
 * and the questions about several conditions are the Inspector's own.
 */
import { clearPlace, readDrawn } from "@/utils/clearPlace";
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { DialogHeader } from "@/components/common/dialog/DialogHeader";
import { useDismiss } from "@/components/common/dialog/useDismiss";
import { ConditionForm } from "@/components/inspector/scheduling/ConditionForm";
import { useConditionCatalog } from "@/stores/conditionCatalogStore";
import { useConditionPlacing, type PendingCondition } from "@/stores/conditionPlacingStore";
import { useModelStore } from "@/stores/modelStore";
import { addCondition, placeOrdering, type Placed } from "@/utils/placeCondition";
import { conditionItem, conditionQuestion, nodeField } from "@/utils/conditionItems";
import { GONE, scheduleOf, settledSchedule } from "@/utils/dropCondition";
import { setStop } from "@/utils/scheduleEdits";
import { partsText, stopSentence, stopStart, type ConditionSpec, type Schedule } from "@/utils/schedule";
import { usePaletteStore } from "@/stores/paletteStore";

const px = (n: number) => n;

const EDGE = 12;
/** Top centre, like the hint it follows, unless a node is there and another place is clear. */
const PLACES: CSSProperties[] = [
  { top: EDGE, left: "50%", transform: "translateX(-50%)" },
  { top: EDGE, right: EDGE },
  { top: EDGE, left: EDGE },
  { bottom: EDGE, left: "50%", transform: "translateX(-50%)" },
  { bottom: EDGE, right: EDGE },
  { bottom: EDGE, left: EDGE },
];

/** How much of the nodes (an open frame's inside isn't one) this box covers. */
function covers(r: { left: number; top: number; right: number; bottom: number }): number {
  let area = 0;
  for (const n of document.querySelectorAll(".react-flow__node:not(.react-flow__node-compositionNode)")) {
    const b = n.getBoundingClientRect();
    area += Math.max(0, Math.min(r.right, b.right) - Math.max(r.left, b.left)) * Math.max(0, Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top));
  }
  return area;
}

export function ConditionPlacer() {
  const pending = useConditionPlacing((s) => s.pending);
  const schedules = useModelStore((s) => s.schedules);
  const schedule = pending && scheduleOf(pending, schedules);
  // The composition, or the node, went (an Undo, another model): nothing to ask about.
  if (!pending || !schedule || (pending.owner && !schedule.nodes.some((n) => n.name === pending.owner!.name))) return null;
  return <Open key={`${pending.type}/${pending.owner?.name ?? ""}`} pending={pending} schedule={schedule} />;
}

function Open({ pending, schedule }: { pending: PendingCondition; schedule: Schedule }) {
  const catalog = useConditionCatalog();
  const clicked = useConditionPlacing((s) => s.clicked);
  const schedules = useModelStore((s) => s.schedules);
  const entry = conditionItem(pending.type)!;
  const { owner, use } = pending;
  const back = useRef(pending.returnFocus);
  const close = () => {
    useConditionPlacing.getState().end();
    if (back.current?.isConnected) back.current.focus();
  };
  useDismiss(true, close);
  const nested = schedule.path.length > 0 || schedules.some((s) => s.path.includes(schedule.name));
  const stop = schedule.stops.find((r) => r.scale === "TRIAL");
  const field = nodeField(entry);
  const title = owner ? conditionQuestion(entry, owner.name) : `When should a trial of ${schedule.name} end?`;

  // Where it hides nothing on the graph, or the least, chosen once, as it opens: nodes
  // are what it asks to have clicked.
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState(PLACES[0]);
  useLayoutEffect(() => {
    const el = box.current;
    const pane = el?.parentElement?.getBoundingClientRect();
    if (!el || !pane) return;
    const { width, height } = el.getBoundingClientRect();
    const drawn = readDrawn(el.parentElement!, el);
    const clear = clearPlace(pane.width, pane.height, width, height, drawn) ?? clearPlace(pane.width, pane.height, width, height, drawn, true);
    if (clear) return setPlace({ left: clear.x, top: clear.y, maxHeight: pane.height - clear.y - EDGE });
    const hidden = PLACES.map((p) => {
      const x = p.left === "50%" ? pane.left + (pane.width - width) / 2 : "left" in p ? pane.left + EDGE : pane.right - EDGE - width;
      const y = "top" in p ? pane.top + EDGE : pane.bottom - EDGE - height;
      return covers({ left: x, top: y, right: x + width, bottom: y + height });
    });
    setPlace(PLACES[hidden.indexOf(Math.min(...hidden))]);
  }, []);

  const save = async (spec: ConditionSpec): Promise<string | null> => {
    const now = await settledSchedule(pending);
    if (!now) return GONE;
    let placed: Placed;
    if (use === "stop") {
      const why = await setStop(now, "TRIAL", spec);
      placed = why ? { done: false, why } : { done: true };
    } else placed = use === "ordering" ? await placeOrdering(now, owner!, spec, catalog) : await addCondition(now, owner!, spec);
    if (placed.done) {
      usePaletteStore.getState().addRecentlyUsed(pending.type);
      close();
    }
    return placed.why ?? null;
  };

  return (
    <div
      ref={box}
      role="dialog" aria-labelledby="condition-placer-title" data-testid="condition-placer"
      style={{
        position: "absolute", maxHeight: "calc(100% - 24px)", ...place, zIndex: 21,
        width: "min(320px, calc(100% - 24px))", display: "flex", flexDirection: "column", overflow: "hidden",
        background: "var(--pnv-surface)", border: "1px solid var(--pnv-border-light)", borderRadius: 8, boxShadow: "var(--pnv-shadow-popover)",
      }}
    >
      <DialogHeader compact title={title} titleId="condition-placer-title" onClose={close} />
      <div style={{ padding: "8px 12px 12px", overflow: "auto", fontSize: "var(--pnv-fs-12)", display: "flex", flexDirection: "column", gap: 6 }}>
        {field && <div data-testid="condition-placer-hint">Click {field.kind === "nodes" && !field.single ? "nodes" : "a node"}, or choose:</div>}
        {use === "stop" && stop && !stop.default && <div data-testid="condition-placer-replaces">Now: {partsText(stopSentence(stop, catalog))}. This replaces it.</div>}
        <ConditionForm
          schedule={schedule} nested={nested} use={use} owner={owner?.name ?? null}
          lead={owner ? `${owner.name} runs` : partsText(stopStart("TRIAL")).trim()}
          saveLabel="Add" fontPx={px} chosen={{ type: pending.type, prefer: pending.prefer }} clicked={clicked}
          onSave={save} onCancel={close}
        />
      </div>
    </div>
  );
}
