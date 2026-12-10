/**
 * Add a controller to this composition… / Edit controller… (#658).
 *
 * In PsyNeuLink an OptimizationControlMechanism is not a node on its own: it
 * is a composition's controller, set with `add_controller`. This dialog asks,
 * in plain words, what PsyNeuLink needs for one:
 *
 * - what it monitors: output ports, from a list or picked on the graph;
 * - what it controls: parameters, each with the values (or range) to try;
 * - the objective: PsyNeuLink's default, a sum, or a reward rate, made as
 *   large or as small as possible;
 * - the search: a grid search, trying every combination.
 *
 * Saving writes `comp.add_controller(pnl.OptimizationControlMechanism(...))`
 * through the structural-edit path; one Undo takes it out again. Remove
 * controller takes it out of the file.
 *
 * Closes the shared ways (#1289): the × in its header, Escape, a click
 * outside, and Cancel. While picking on the graph it steps aside to a bar at
 * the top of the window; Escape then stops picking, not the dialog.
 */

import { useEffect, useMemo, useState, type CSSProperties } from "react";

import { useControllerDialogStore } from "@/stores/controllerDialogStore";
import { useModelStore } from "@/stores/modelStore";
import { removeController, setController } from "@/utils/controllerActions";
import {
  defaultObjective,
  draftFrom,
  draftProblems,
  newSignal,
  objectiveBlock,
  signalCount,
  type CompositionControlInfo,
  type ControllerDraft,
  type Direction,
  type DraftSignal,
  type Objective,
} from "@/utils/controllerSpec";
import { Button } from "./Button";
import { DialogHeader } from "./dialog/DialogHeader";
import { useDismiss } from "./dialog/useDismiss";

/** Drawn by App; renders nothing until a menu or the Inspector opens it. */
export function ControllerDialog() {
  const composition = useControllerDialogStore((s) => s.composition);
  const info = useModelStore((s) => (composition ? s.compositionControl[composition] : undefined));
  if (!composition || !info) return null;
  return <ControllerEditor key={composition} composition={composition} info={info} />;
}

const OBJECTIVES: { id: Objective; label: string; code: string }[] = [
  { id: "default", label: "PsyNeuLink's default: the monitored output itself", code: "monitor_for_control=[…]" },
  { id: "sum", label: "The sum of what it monitors", code: "ObjectiveMechanism(function=Reduce / LinearCombination(SUM))" },
  { id: "ratio", label: "Reward rate: the first output divided by the second", code: "LinearCombination(PRODUCT, exponents=[[1], [-1]])" },
];

const field: CSSProperties = {
  fontSize: "var(--pnv-fs-13)",
  padding: "3px 6px",
  border: "1px solid var(--pnv-border-light)",
  borderRadius: 4,
  background: "var(--pnv-surface)",
  color: "var(--pnv-text-body)",
  minWidth: 0,
};

const sectionTitle: CSSProperties = {
  fontSize: "var(--pnv-fs-13)",
  fontWeight: 600,
  color: "var(--pnv-text)",
  margin: "14px 0 6px",
};

const hint: CSSProperties = { fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-muted)", lineHeight: 1.5 };

function ControllerEditor({ composition, info }: { composition: string; info: CompositionControlInfo }) {
  const close = useControllerDialogStore((s) => s.close);
  const picking = useControllerDialogStore((s) => s.picking);
  const picked = useControllerDialogStore((s) => s.picked);
  const startPicking = useControllerDialogStore((s) => s.startPicking);
  const pick = useControllerDialogStore((s) => s.pick);
  const existing = info.controller;
  const [draft, setDraft] = useState<ControllerDraft>(() => draftFrom(info));
  const [objectiveTouched, setObjectiveTouched] = useState(!!existing);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nodes = info.nodes;

  useDismiss(true, () => {
    if (busy) return;
    if (useControllerDialogStore.getState().picking) pick(null);
    else close();
  });

  const update = (next: Partial<ControllerDraft>) => {
    setError(null);
    setDraft((d) => {
      const merged = { ...d, ...next };
      // Until the objective is chosen by hand, it follows what is monitored.
      if (next.monitor && !objectiveTouched) merged.objective = defaultObjective(merged.monitor, nodes);
      return merged;
    });
  };

  // A node clicked on the graph while picking: monitor its first output.
  useEffect(() => {
    if (picked === null) return;
    const varName = useControllerDialogStore.getState().takePicked();
    const node = nodes.find((n) => n.varName === varName);
    if (!node) {
      if (varName) setError(`${varName} isn't one of ${info.name}'s own nodes, so its controller can't monitor it`);
      return;
    }
    const port = node.outputPorts[0]?.name ?? "";
    if (!draft.monitor.some((m) => m.node === node.varName && m.port === port)) {
      update({ monitor: [...draft.monitor, { node: node.varName, port }] });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked]);

  const problems = useMemo(() => draftProblems(draft, nodes), [draft, nodes]);
  const combinations = draft.signals.reduce((acc, s) => {
    const n = signalCount(s);
    return typeof n === "number" ? acc * n : acc;
  }, 1);
  const replacesHandWritten =
    !!existing && (existing.settings?.type !== "OptimizationControlMechanism" || existing.settings?.objective === "other");

  const save = async () => {
    setBusy(true);
    const err = await setController(composition, draft, !!existing);
    setBusy(false);
    if (err) setError(err);
    else close();
  };
  const remove = async () => {
    setBusy(true);
    const err = await removeController(composition);
    setBusy(false);
    if (err) setError(err);
    else close();
  };

  const title = existing ? `Edit the controller of ${info.name}` : `Add a controller to ${info.name}`;
  const nodeOf = (varName: string) => nodes.find((n) => n.varName === varName);
  const setSignal = (i: number, next: Partial<DraftSignal>) =>
    update({ signals: draft.signals.map((s, j) => (j === i ? { ...s, ...next } : s)) });

  if (picking) {
    return (
      <div
        role="dialog"
        aria-labelledby="controller-dialog-title"
        data-testid="controller-pick-bar"
        style={{
          position: "fixed", top: 56, left: "50%", transform: "translateX(-50%)", zIndex: 9000,
          background: "var(--pnv-surface)", borderRadius: 8, boxShadow: "var(--pnv-shadow-dialog)", minWidth: 360,
        }}
      >
        <DialogHeader title="Click a node on the graph to monitor its output" titleId="controller-dialog-title" onClose={() => pick(null)} compact>
          <Button kind="small" data-testid="controller-pick-cancel" onClick={() => pick(null)}>
            Back to the controller
          </Button>
        </DialogHeader>
      </div>
    );
  }

  return (
    <div
      data-testid="controller-dialog-backdrop"
      style={{
        position: "fixed", inset: 0, zIndex: 9000, display: "flex",
        alignItems: "center", justifyContent: "center", background: "var(--pnv-scrim)",
      }}
      onClick={() => {
        if (!busy) close();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="controller-dialog-title"
        data-testid="controller-dialog"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(760px, 94%)", maxHeight: "88%", display: "flex", flexDirection: "column",
          background: "var(--pnv-surface)", borderRadius: 8, boxShadow: "var(--pnv-shadow-dialog)", overflow: "hidden",
        }}
      >
        <DialogHeader title={title} titleId="controller-dialog-title" onClose={() => !busy && close()} />

        <div style={{ padding: "4px 20px 12px", overflow: "auto", flex: 1 }}>
          <p style={{ ...hint, margin: "8px 0 0" }}>
            Before each trial, the controller tries the values you give for the parameters it controls, and
            keeps the combination that does best by the objective. PsyNeuLink calls it an
            OptimizationControlMechanism; this writes <code>{composition}.add_controller(…)</code> into the code.
          </p>
          {replacesHandWritten && (
            <div
              data-testid="controller-replaces-note"
              style={{
                ...hint, marginTop: 8, padding: "6px 10px", borderRadius: 6, color: "var(--pnv-text-body)",
                background: "var(--pnv-warning-tint)", border: "1px solid var(--pnv-warning-border)",
              }}
            >
              Saving replaces this composition's controller, <strong>{existing!.name}</strong>
              {existing!.settings?.type ? ` (a ${existing!.settings.type}` : ""}
              {existing!.settings?.objectiveFunction ? `, objective ${existing!.settings.objectiveFunction})` : existing!.settings?.type ? ")" : ""},
              with the one set here. Undo puts it back.
            </div>
          )}

          <div style={sectionTitle}>What it monitors</div>
          <div style={hint}>The outputs the objective is computed from.</div>
          {draft.monitor.map((m, i) => {
            const node = nodeOf(m.node);
            return (
              <div key={i} data-testid={`controller-monitor-${i}`} style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 6 }}>
                <select
                  aria-label="Node to monitor"
                  data-testid={`controller-monitor-node-${i}`}
                  style={{ ...field, flex: 1 }}
                  value={m.node}
                  onChange={(e) => {
                    const n = nodeOf(e.target.value);
                    update({ monitor: draft.monitor.map((x, j) => (j === i ? { node: e.target.value, port: n?.outputPorts[0]?.name ?? "" } : x)) });
                  }}
                >
                  {nodes.map((n) => <option key={n.varName} value={n.varName}>{n.name}</option>)}
                </select>
                <select
                  aria-label="Output port"
                  data-testid={`controller-monitor-port-${i}`}
                  style={{ ...field, flex: 1 }}
                  value={m.port}
                  onChange={(e) => update({ monitor: draft.monitor.map((x, j) => (j === i ? { ...x, port: e.target.value } : x)) })}
                >
                  {(node?.outputPorts ?? []).map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
                </select>
                <Button kind="small" aria-label="Stop monitoring this output" data-tip="Stop monitoring this output" onClick={() => update({ monitor: draft.monitor.filter((_, j) => j !== i) })}>
                  Remove
                </Button>
              </div>
            );
          })}
          <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
            <Button
              kind="secondary"
              data-testid="controller-add-monitor"
              disabled={!nodes.length}
              onClick={() => {
                const n = nodes[nodes.length - 1];
                update({ monitor: [...draft.monitor, { node: n.varName, port: n.outputPorts[0]?.name ?? "" }] });
              }}
            >
              Add an output
            </Button>
            <Button kind="secondary" data-testid="controller-pick-on-graph" onClick={startPicking}>
              Pick on the graph…
            </Button>
          </div>

          <div style={sectionTitle}>What it controls</div>
          <div style={hint}>Each parameter, with the values to try: a list, or a range from a start to an end in steps.</div>
          {draft.signals.map((s, i) => {
            const node = nodeOf(s.node);
            const count = signalCount(s);
            return (
              <div key={i} data-testid={`controller-signal-${i}`} style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 6, flexWrap: "wrap" }}>
                <select
                  aria-label="Node to control"
                  data-testid={`controller-signal-node-${i}`}
                  style={{ ...field, flex: "1 1 120px" }}
                  value={s.node}
                  onChange={(e) => {
                    const n = nodeOf(e.target.value);
                    if (n) setSignal(i, newSignal(n, n.parameterPorts[0]?.name ?? ""));
                  }}
                >
                  {nodes.map((n) => <option key={n.varName} value={n.varName}>{n.name}</option>)}
                </select>
                <select
                  aria-label="Parameter"
                  data-testid={`controller-signal-param-${i}`}
                  style={{ ...field, flex: "1 1 100px" }}
                  value={s.parameter}
                  onChange={(e) => node && setSignal(i, { ...newSignal(node, e.target.value), mode: s.mode })}
                >
                  {(node?.parameterPorts ?? []).map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
                </select>
                <select
                  aria-label="Values or range"
                  data-testid={`controller-signal-mode-${i}`}
                  style={field}
                  value={s.mode}
                  onChange={(e) => setSignal(i, { mode: e.target.value as DraftSignal["mode"] })}
                >
                  <option value="values">values</option>
                  <option value="range">range</option>
                </select>
                {s.mode === "values" ? (
                  <input
                    aria-label="Values to try"
                    data-testid={`controller-signal-values-${i}`}
                    style={{ ...field, flex: "2 1 140px" }}
                    value={s.values}
                    placeholder="0.5, 1, 2"
                    onChange={(e) => setSignal(i, { values: e.target.value })}
                  />
                ) : (
                  <span style={{ display: "flex", gap: 4, alignItems: "center", flex: "2 1 200px", ...hint }}>
                    from <input aria-label="Start" data-testid={`controller-signal-start-${i}`} style={{ ...field, width: 56 }} value={s.start} onChange={(e) => setSignal(i, { start: e.target.value })} />
                    to <input aria-label="End" data-testid={`controller-signal-stop-${i}`} style={{ ...field, width: 56 }} value={s.stop} onChange={(e) => setSignal(i, { stop: e.target.value })} />
                    step <input aria-label="Step" data-testid={`controller-signal-step-${i}`} style={{ ...field, width: 56 }} value={s.step} onChange={(e) => setSignal(i, { step: e.target.value })} />
                  </span>
                )}
                <span style={{ ...hint, minWidth: 64, color: typeof count === "string" ? "var(--pnv-danger)" : hint.color }}>
                  {typeof count === "number" ? `${count} value${count === 1 ? "" : "s"}` : ""}
                </span>
                <Button kind="small" aria-label="Stop controlling this parameter" data-tip="Stop controlling this parameter" onClick={() => update({ signals: draft.signals.filter((_, j) => j !== i) })}>
                  Remove
                </Button>
              </div>
            );
          })}
          <div style={{ marginTop: 8 }}>
            <Button
              kind="secondary"
              data-testid="controller-add-signal"
              disabled={!nodes.some((n) => n.parameterPorts.length)}
              onClick={() => {
                const n = nodes.find((x) => x.parameterPorts.length)!;
                update({ signals: [...draft.signals, newSignal(n, n.parameterPorts[0].name)] });
              }}
            >
              Add a parameter
            </Button>
          </div>

          <div style={sectionTitle}>Objective</div>
          <div role="radiogroup" aria-label="Objective">
            {OBJECTIVES.map((o) => {
              const block = draft.monitor.length ? objectiveBlock(o.id, draft.monitor, nodes) : null;
              return (
                <label key={o.id} data-tip={block ?? o.code} style={{ display: "flex", gap: 6, alignItems: "baseline", marginTop: 4, fontSize: "var(--pnv-fs-13)", color: block ? "var(--pnv-text-faint)" : "var(--pnv-text-body)", cursor: block ? "default" : "pointer" }}>
                  <input
                    type="radio"
                    name="controller-objective"
                    data-testid={`controller-objective-${o.id}`}
                    checked={draft.objective === o.id}
                    disabled={!!block}
                    onChange={() => { setObjectiveTouched(true); update({ objective: o.id }); }}
                  />
                  {o.label}
                  {block && <span style={hint}> ({block})</span>}
                </label>
              );
            })}
          </div>
          <div role="radiogroup" aria-label="Direction" style={{ display: "flex", gap: 16, marginTop: 8 }}>
            {(["maximize", "minimize"] as Direction[]).map((d) => (
              <label key={d} style={{ display: "flex", gap: 6, alignItems: "baseline", fontSize: "var(--pnv-fs-13)", color: "var(--pnv-text-body)", cursor: "pointer" }}>
                <input
                  type="radio"
                  name="controller-direction"
                  data-testid={`controller-direction-${d}`}
                  checked={draft.direction === d}
                  onChange={() => update({ direction: d })}
                />
                {d === "maximize" ? "Make it as large as possible" : "Make it as small as possible"}
              </label>
            ))}
          </div>

          <div style={sectionTitle}>Search</div>
          <label style={{ display: "flex", gap: 6, alignItems: "baseline", fontSize: "var(--pnv-fs-13)", color: "var(--pnv-text-body)" }}>
            <input type="radio" name="controller-search" data-testid="controller-search-grid" checked readOnly />
            Grid search: try every combination (PsyNeuLink's GridSearch)
          </label>
          <div style={{ ...hint, marginTop: 4 }} data-testid="controller-combinations">
            {draft.signals.length > 0 &&
              `${combinations.toLocaleString()} combination${combinations === 1 ? "" : "s"} tried before every trial. `}
            Other PsyNeuLink search functions can be set in the code.
          </div>
        </div>

        <div style={{ borderTop: "1px solid var(--pnv-border-faint)", padding: "10px 20px", display: "flex", gap: 8, alignItems: "center" }}>
          <div style={{ flex: 1, ...hint }} data-testid="controller-problems">
            {error ? <span style={{ color: "var(--pnv-danger)" }}>{error}</span> : problems[0] ?? ""}
          </div>
          {existing && (
            <Button kind="danger" data-testid="controller-remove" disabled={busy} onClick={remove}>
              Remove controller
            </Button>
          )}
          <Button kind="secondary" disabled={busy} onClick={close}>Cancel</Button>
          <Button kind="primary" data-testid="controller-save" disabled={busy || problems.length > 0} onClick={save}>
            {existing ? "Save controller" : "Add controller"}
          </Button>
        </div>
      </div>
    </div>
  );
}
