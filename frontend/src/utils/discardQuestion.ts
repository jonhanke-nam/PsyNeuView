/**
 * The question asked before an open takes code that isn't saved (#345, #822).
 * Its own module: modelOpenSequence.ts is imported by the browser tests'
 * helpers through the stores, and the tutorial guard this needs is not.
 */
import { useModelStore } from "@/stores/modelStore";
import { discardIsApproved } from "@/utils/tutorialGuard";

/** Ask before unsaved code goes (#345). True when there is none, or it may go. */
export function mayDiscard(then = "Load"): boolean {
  const { filePath, source, savedSource } = useModelStore.getState();
  if (!filePath || source === savedSource) return true;
  // Already answered: the learner chose not to save these (#172).
  if (discardIsApproved()) return true;
  return window.confirm(`You have unsaved changes that will be lost. ${then} anyway?`);
}
