/**
 * Asks for what a ParameterEstimationComposition needs before it is added
 * (#620): `parameters`, `outcome_variables` and `optimization_function`,
 * each as Python, as it is written into the model. It wraps the open model
 * (`model=`), so it is written after the model rather than inside it.
 *
 * Closes the shared ways (#1289): the × in its header, Escape, a click
 * outside, and Cancel. Opened by `useParameterEstimationStore.ask()`.
 */
import { useState } from "react";

import { DialogHeader } from "@/components/common/dialog/DialogHeader";
import { useDismiss } from "@/components/common/dialog/useDismiss";
import { Button } from "@/components/common/Button";
import { DIALOG_SCRIM_BOTTOM } from "@/constants/zLayers";
import { type PecAnswers, useParameterEstimationStore } from "@/stores/parameterEstimationStore";

/** The optimisation function offered to start with. */
export const DEFAULT_PEC_OPTIMIZATION = "pnl.PECOptimizationFunction(method='differential_evolution')";

const FIELDS: { key: keyof PecAnswers; label: string; help: string; placeholder: string }[] = [
  {
    key: "parameters",
    label: "parameters",
    help: "Which parameters to estimate, and the values to search.",
    placeholder: '{("slope", my_mechanism): [1, 2]}',
  },
  {
    key: "outcome_variables",
    label: "outcome_variables",
    help: "The mechanisms whose outputs are compared with the data.",
    placeholder: "[my_output_mechanism]",
  },
  {
    key: "optimization_function",
    label: "optimization_function",
    help: "How to search.",
    placeholder: DEFAULT_PEC_OPTIMIZATION,
  },
];

export function ParameterEstimationDialog() {
  const answer = useParameterEstimationStore((s) => s.answer);
  if (!answer) return null;
  return <Dialog answer={answer} />;
}

function Dialog({ answer }: { answer: (a: PecAnswers | null) => void }) {
  const [values, setValues] = useState<PecAnswers>({
    parameters: "",
    outcome_variables: "",
    optimization_function: DEFAULT_PEC_OPTIMIZATION,
  });
  const cancel = () => answer(null);
  useDismiss(true, cancel);
  const complete = FIELDS.every((f) => values[f.key].trim());
  const submit = () => {
    if (!complete) return;
    answer({
      parameters: values.parameters.trim(),
      outcome_variables: values.outcome_variables.trim(),
      optimization_function: values.optimization_function.trim(),
    });
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0, bottom: DIALOG_SCRIM_BOTTOM,
        background: "var(--pnv-scrim)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 10000,
      }}
      onClick={cancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pec-dialog-title"
        data-testid="pec-dialog"
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--pnv-surface)",
          borderRadius: 12,
          maxWidth: 520,
          width: "90%",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          boxShadow: "var(--pnv-shadow-dialog)",
        }}
      >
        <DialogHeader title="Add a ParameterEstimationComposition" titleId="pec-dialog-title" onClose={cancel} />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          style={{ padding: "12px 28px 24px", display: "flex", flexDirection: "column", gap: 12 }}
        >
          <div style={{ fontSize: "var(--pnv-fs-13)", color: "var(--pnv-text-body)" }}>
            It needs these three before it can be made. Write each as Python, as it goes into the code. It
            estimates parameters of this model, so it is added after the model, not inside it.
          </div>
          {FIELDS.map((f) => (
            <label key={f.key} style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              <span style={{ fontSize: "var(--pnv-fs-12)", fontWeight: 600, color: "var(--pnv-text-body)", fontFamily: "var(--pnv-font-mono)" }}>
                {f.label}
              </span>
              <span style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-muted)" }}>{f.help}</span>
              <input
                data-testid={`pec-${f.key}`}
                value={values[f.key]}
                placeholder={f.placeholder}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                style={{
                  padding: "6px 10px",
                  fontSize: "var(--pnv-fs-13)",
                  border: "1px solid var(--pnv-border)",
                  borderRadius: 6,
                  fontFamily: "var(--pnv-font-mono)",
                  boxSizing: "border-box",
                  width: "100%",
                }}
              />
            </label>
          ))}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 4 }}>
            <Button kind="secondary" type="button" onClick={cancel}>
              Cancel
            </Button>
            <Button kind="primary" type="submit" disabled={!complete} data-testid="pec-add">
              Add
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
