/**
 * Add learning to this pathway (#657): the short dialog.
 *
 * Opened from the node menu on selected nodes, from the Inspector (a
 * composition, or the selection) and from the Learn tab when the model has no
 * learning. It shows the pathway, offers only the learning types PsyNeuLink
 * accepts for it (the others are listed, greyed, with the reason), takes a
 * learning rate, and for the supervised types names the output whose target
 * is learned. Add learning writes PsyNeuLink's own call into the code
 * (utils/learningPathway.ts); PsyNeuLink builds the rest. One Undo removes it.
 *
 * Closes the shared ways (#1289): the × in its header, Escape, a click
 * outside, and Cancel. Add learning is the primary action, not the default.
 */

import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/common/Button";
import { DialogHeader } from "@/components/common/dialog/DialogHeader";
import { useDismiss } from "@/components/common/dialog/useDismiss";
import { useModelStore } from "@/stores/modelStore";
import {
  addLearning,
  LEARNING_TYPES,
  learningOptions,
  pathwayNode,
  useAddLearningDialog,
  type AddLearningRequest,
  type LearningType,
  type PathwayNode,
} from "@/utils/learningPathway";

/** Drawn by App; renders nothing until something opens it. */
export function AddLearningDialog() {
  const request = useAddLearningDialog((s) => s.request);
  if (!request) return null;
  return <AddLearning request={request} />;
}

function AddLearning({ request }: { request: AddLearningRequest }) {
  const hide = useAddLearningDialog((s) => s.hide);
  const nodes = useModelStore((s) => s.nodes);
  const meta = useModelStore((s) => s.compositionMeta[request.composition]);
  const displayName = useModelStore((s) => s.compositionDisplayNames[request.composition]) || request.composition;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rate, setRate] = useState("");

  useDismiss(true, () => {
    if (!busy) hide();
  });

  const full: PathwayNode[] = useMemo(
    () =>
      request.pathway
        .map((id) => pathwayNode(nodes.find((n) => n.id === id) as never))
        .filter((p): p is PathwayNode => p !== null),
    [request.pathway, nodes],
  );
  // For a supervised type, the output whose target is learned is the last
  // node of the pathway PsyNeuLink is given: choosing an earlier one ends
  // the pathway there.
  const [outputIdx, setOutputIdx] = useState(Math.max(0, full.length - 1));
  const autodiff = !!meta?.isAutodiff;
  const pathway = useMemo(() => full.slice(0, outputIdx + 1), [full, outputIdx]);
  const options = useMemo(() => learningOptions(pathway, meta?.type ?? null), [pathway, meta]);
  const [type, setType] = useState<LearningType | null>(null);
  // Start on the first type that fits; keep the person's pick while it still does.
  useEffect(() => {
    if (!type || !options.find((o) => o.id === type)?.valid) {
      const first = options.find((o) => o.valid);
      setType(first ? first.id : null);
    }
  }, [options, type]);

  const chosen = options.find((o) => o.id === type);
  const rateValid = rate.trim() === "" || (Number.isFinite(Number(rate.trim())) && Number(rate.trim()) > 0);
  const canAdd = !autodiff && !request.problem && !!chosen?.valid && rateValid && !busy;

  const onAdd = async () => {
    if (!type) return;
    setBusy(true);
    setError(null);
    const err = await addLearning({ composition: request.composition, type, pathway, learningRate: rate });
    setBusy(false);
    if (err) setError(err);
    else hide();
  };

  const note = (text: string, testId: string, tone: "warning" | "info" = "warning") => (
    <div
      data-testid={testId}
      style={{
        fontSize: "var(--pnv-fs-13)", lineHeight: 1.5, padding: "8px 12px", borderRadius: 6, color: "var(--pnv-text-body)",
        background: tone === "warning" ? "var(--pnv-warning-tint)" : "var(--pnv-surface-sunken)",
        border: `1px solid ${tone === "warning" ? "var(--pnv-warning-border)" : "var(--pnv-border-faint)"}`,
      }}
    >
      {text}
    </div>
  );

  return (
    <div
      data-testid="add-learning-backdrop"
      style={{
        position: "fixed", inset: 0, zIndex: 9000, display: "flex",
        alignItems: "center", justifyContent: "center", background: "var(--pnv-scrim)",
      }}
      onClick={() => {
        if (!busy) hide();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-learning-title"
        data-testid="add-learning-dialog"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(520px, 94%)", maxHeight: "86%", display: "flex", flexDirection: "column",
          background: "var(--pnv-surface)", borderRadius: 8, boxShadow: "var(--pnv-shadow-dialog)", overflow: "hidden",
        }}
      >
        <DialogHeader
          title={full.length === 1 ? "Add learning to this node" : "Add learning to this pathway"}
          titleId="add-learning-title"
          onClose={hide}
        >
          <span style={{ fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-muted)" }}>in {displayName}</span>
        </DialogHeader>

        <div style={{ padding: "12px 16px", overflow: "auto", display: "flex", flexDirection: "column", gap: 12, fontSize: "var(--pnv-fs-13)" }}>
          {autodiff &&
            note(
              `${displayName} is an AutodiffComposition: learning is built in, so there is nothing to add. Train it with Learn, in the Execution tab.`,
              "add-learning-autodiff",
              "info",
            )}
          {!autodiff && request.problem && note(request.problem, "add-learning-problem")}

          {!autodiff && full.length > 0 && (
            <div>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>Pathway</div>
              <div data-testid="add-learning-pathway" style={{ fontFamily: "var(--pnv-font-mono)", color: "var(--pnv-text-body)" }}>
                {pathway.map((p) => p.label).join(" → ")}
              </div>
            </div>
          )}

          {!autodiff && !request.problem && full.length > 0 && (
            <fieldset style={{ border: "none", margin: 0, padding: 0 }}>
              <legend style={{ fontWeight: 600, marginBottom: 4, padding: 0 }}>Learning type</legend>
              {LEARNING_TYPES.map((t) => {
                const opt = options.find((o) => o.id === t.id)!;
                return (
                  <label
                    key={t.id}
                    data-testid={`add-learning-type-${t.id}`}
                    data-tip={opt.valid ? t.about : opt.reason ?? undefined}
                    style={{
                      display: "flex", gap: 8, alignItems: "baseline", padding: "3px 0",
                      color: opt.valid ? "var(--pnv-text-body)" : "var(--pnv-text-faint)",
                      cursor: opt.valid ? "pointer" : "default",
                    }}
                  >
                    <input
                      type="radio"
                      name="add-learning-type"
                      value={t.id}
                      checked={type === t.id}
                      disabled={!opt.valid}
                      onChange={() => setType(t.id)}
                    />
                    <span>
                      {t.label}
                      <span style={{ fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-muted)", marginLeft: 6 }}>
                        {opt.valid ? t.about : opt.reason}
                      </span>
                    </span>
                  </label>
                );
              })}
            </fieldset>
          )}

          {!autodiff && !request.problem && full.length > 1 && (
            <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span style={{ fontWeight: 600 }}>Output whose target is learned</span>
              <select
                data-testid="add-learning-output"
                value={outputIdx}
                onChange={(e) => setOutputIdx(Number(e.target.value))}
              >
                {full.map((p, i) =>
                  i === 0 ? null : (
                    <option key={p.id} value={i}>
                      {p.label}
                    </option>
                  ),
                )}
              </select>
            </label>
          )}

          {!autodiff && !request.problem && full.length > 0 && (
            <label style={{ display: "flex", gap: 8, alignItems: "center" }} data-tip="Leave empty for PsyNeuLink's default learning rate">
              <span style={{ fontWeight: 600 }}>Learning rate</span>
              <input
                data-testid="add-learning-rate"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
                placeholder="PsyNeuLink's default"
                inputMode="decimal"
                style={{
                  width: 140, padding: "3px 6px",
                  border: `1px solid ${rateValid ? "var(--pnv-border-light)" : "var(--pnv-danger)"}`, borderRadius: 4,
                }}
              />
              {!rateValid && <span style={{ color: "var(--pnv-danger)", fontSize: "var(--pnv-fs-12)" }}>a positive number</span>}
            </label>
          )}

          {!autodiff && type && chosen?.valid && (
            <div data-testid="add-learning-writes" style={{ fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-muted)", lineHeight: 1.5 }}>
              {LEARNING_TYPES.find((t) => t.id === type)!.supervised ? (
                <>
                  Writes <code>{request.composition}.{LEARNING_TYPES.find((t) => t.id === type)!.call}(…)</code> into the
                  code. PsyNeuLink adds a TARGET input for {pathway[pathway.length - 1]?.label}, a comparator, the learning
                  mechanisms and their learning projections. One Undo takes it out.
                </>
              ) : (
                <>
                  Writes <code>enable_learning=True</code> into {pathway[0]?.varName}&apos;s constructor. PsyNeuLink adds its
                  learning mechanism. One Undo takes it out.
                </>
              )}
            </div>
          )}

          {error && note(error, "add-learning-error")}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "10px 16px", borderTop: "1px solid var(--pnv-border-faint)" }}>
          <Button kind="secondary" onClick={hide} disabled={busy} data-testid="add-learning-cancel">
            {autodiff ? "Close" : "Cancel"}
          </Button>
          {!autodiff && (
            <Button kind="primary" onClick={() => void onAdd()} disabled={!canAdd} data-testid="add-learning-confirm">
              {busy ? "Adding…" : "Add learning"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
