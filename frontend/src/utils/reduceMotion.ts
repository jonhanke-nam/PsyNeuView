/**
 * Reduce motion: Settings ▸ Appearance ▸ Motion (#637).
 *
 * PsyNeuView follows the system's "reduce motion" request by default, and the
 * setting can turn it on or off for this app whatever the system says. While
 * it is on, `<html>` carries REDUCE_MOTION_CLASS, under which index.css stops
 * every CSS animation and transition (spinners stand still, notices appear
 * without sliding, the status strip doesn't pulse, the walkthrough's pointer
 * jumps instead of gliding), and script that moves things (the keyboard
 * placer's pan, a smooth scroll) asks `motionReduced()` and moves at once.
 *
 * Pure: no DOM, so it is unit-tested in node. The store that remembers the
 * choice and puts the class on the page is stores/reduceMotionStore.ts.
 */

export type ReduceMotion = "system" | "on" | "off";

export const REDUCE_MOTION_CHOICES: readonly { id: ReduceMotion; label: string }[] = [
  { id: "system", label: "Follow the system" },
  { id: "on", label: "On: no animations" },
  { id: "off", label: "Off: animations on" },
];

export const DEFAULT_REDUCE_MOTION: ReduceMotion = "system";

/** The class on `<html>` that index.css keys its still rules on. */
export const REDUCE_MOTION_CLASS = "pnv-reduce-motion";

/** The system's request, as a media query. */
export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export function isReduceMotion(value: unknown): value is ReduceMotion {
  return REDUCE_MOTION_CHOICES.some((c) => c.id === value);
}

/** Whether motion is reduced, given the choice and what the system asks. */
export function motionIsReduced(choice: ReduceMotion, systemAsks: boolean): boolean {
  return choice === "system" ? systemAsks : choice === "on";
}
