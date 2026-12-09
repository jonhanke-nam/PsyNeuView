/**
 * The Parameter Estimation question (#620). A ParameterEstimationComposition
 * can't be made without `parameters`, `outcome_variables` and
 * `optimization_function`, so adding one from the Components panel first
 * asks for them; ParameterEstimationDialog answers.
 */
import { create } from "zustand";

export interface PecAnswers {
  parameters: string;
  outcome_variables: string;
  optimization_function: string;
}

interface State {
  /** Set while the dialog is open: answers it (null for Cancel). */
  answer: ((a: PecAnswers | null) => void) | null;
  /** Open the dialog; resolves with the answers, or null if cancelled. */
  ask: () => Promise<PecAnswers | null>;
}

export const useParameterEstimationStore = create<State>((set, get) => ({
  answer: null,
  ask: () =>
    new Promise((resolve) => {
      // A question still open is cancelled by the new one.
      get().answer?.(null);
      set({
        answer: (a) => {
          set({ answer: null });
          resolve(a);
        },
      });
    }),
}));

/** The type that asks before it is added. */
export const ASKS_BEFORE_ADDING = "ParameterEstimationComposition";
