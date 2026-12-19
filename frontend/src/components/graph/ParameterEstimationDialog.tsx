/**
 * Asks for what a ParameterEstimationComposition needs before it is added
 * (#620): `parameters`, `outcome_variables` and `optimization_function`,
 * each as Python, as it is written into the model. It wraps the open model
 * (`model=`), so it is written after the model rather than inside it.
 *
 * Closes the shared ways (#1289): the × in its header, Escape, a click
 * outside, and Cancel. Opened by `useParameterEstimationStore.ask()`.
 *
 * `parameters` is written the way the PsyNeuLink in use wants it (#893):
 * a bare list of values up to PsyNeuLink 0.21, a dictionary per parameter
 * (`{'bounds': (lo, hi)}`, with an optional `'step'`, or `{'values': [...]}`)
 * on its devel since Dec 2026. The model runner says which.
 */
import { useEffect, useState } from "react";

import { DialogHeader } from "@/components/common/dialog/DialogHeader";
import { useDismiss } from "@/components/common/dialog/useDismiss";
import { Button } from "@/components/common/Button";
import { DIALOG_SCRIM_BOTTOM } from "@/constants/zLayers";
import { type PecAnswers, useParameterEstimationStore } from "@/stores/parameterEstimationStore";
import { type PecSpaceForm, usePaletteStore } from "@/stores/paletteStore";

/** The optimisation function offered to start with. */
export const DEFAULT_PEC_OPTIMIZATION = "pnl.PECOptimizationFunction(method='differential_evolution')";

interface Field {
  key: keyof PecAnswers;
  label: string;
  help: string;
  /** Further lines of help, one per kind of search space. */
  kinds?: { code: string; meaning: string }[];
  placeholder: string;
}

/**
 * The `parameters` field for the PsyNeuLink in use (#893). "list" until the
 * model runner has answered, as in the PsyNeuLink release PsyNeuView ships.
 */
export function parametersField(form: PecSpaceForm | null): Field {
  if (form !== "dict") {
    return {
      key: "parameters",
      label: "parameters",
      help: "Which parameters to estimate, and the values to search.",
      placeholder: '{("slope", my_mechanism): [1, 2]}',
    };
  }
  return {
    key: "parameters",
    label: "parameters",
    help: "Which parameters to estimate, and where to search for each. This PsyNeuLink wants one of these for each parameter:",
    kinds: [
      {
        code: "{'bounds': (1, 2)}",
        meaning: "any value from 1 to 2. Differential evolution, the default solver, needs this kind.",
      },
      { code: "{'bounds': (1, 2), 'step': 0.5}", meaning: "evenly spaced values from 1 to 2: 1, 1.5 and 2." },
      { code: "{'values': [1, 2, 5]}", meaning: "only these values." },
    ],
    placeholder: "{(\"slope\", my_mechanism): {'bounds': (1, 2)}}",
  };
}

/**
 * A note when what was typed is a form this PsyNeuLink refuses (#893), or
 * null. Only the plain cases are caught: a bare list or tuple straight after a
 * `(name, mechanism)` key, and a grid or a list of values with differential
 * evolution, which searches a range.
 */
export function parametersWarning(form: PecSpaceForm | null, parameters: string, optimization: string): string | null {
  if (form !== "dict") return null;
  if (/\)\s*:\s*[[(]/.test(parameters)) {
    return "This PsyNeuLink refuses a bare list. Write a dictionary for each parameter, such as {'bounds': (1, 2)}.";
  }
  if (/differential_evolution/.test(optimization) && /'step'|"step"|'values'|"values"/.test(parameters)) {
    return "Differential evolution searches a range: use {'bounds': (low, high)}, without 'step' or 'values'.";
  }
  return null;
}

const OTHER_FIELDS: Field[] = [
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
  const form = usePaletteStore((s) => s.pecParameterSpaces);
  // Asked again on opening, so it follows a switch of PsyNeuLink source.
  useEffect(() => {
    void usePaletteStore.getState().loadAvailability();
  }, []);
  const fields = [parametersField(form), ...OTHER_FIELDS];
  const warning = parametersWarning(form, values.parameters, values.optimization_function);
  const cancel = () => answer(null);
  useDismiss(true, cancel);
  const complete = fields.every((f) => values[f.key].trim());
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
          {fields.map((f) => (
            <label key={f.key} style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              <span style={{ fontSize: "var(--pnv-fs-12)", fontWeight: 600, color: "var(--pnv-text-body)", fontFamily: "var(--pnv-font-mono)" }}>
                {f.label}
              </span>
              <span style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-muted)" }}>{f.help}</span>
              {f.kinds && (
                // Spans, not a list: a <label> holds only phrasing content.
                <span
                  data-testid={`pec-${f.key}-kinds`}
                  style={{ display: "flex", flexDirection: "column", gap: 1, paddingLeft: 10, fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-muted)" }}
                >
                  {f.kinds.map((k) => (
                    <span key={k.code}>
                      <code style={{ fontFamily: "var(--pnv-font-mono)" }}>{k.code}</code>: {k.meaning}
                    </span>
                  ))}
                </span>
              )}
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
              {f.key === "parameters" && warning && (
                <span data-testid="pec-parameters-warning" role="status" style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-warning-text)" }}>
                  {warning}
                </span>
              )}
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
