/**
 * How time limits and stops are said (#882): a limit as a length
 * ("2-minute"), and a stopped learning as a stop, not a failure, with what
 * it kept.
 */

/** A limit as an adjective: "10-minute", "90-second", "1-hour". */
export function limitWords(seconds: number): string {
  const s = Math.round(seconds);
  if (s >= 3600 && s % 3600 === 0) return `${s / 3600}-hour`;
  if (s >= 60 && s % 60 === 0) return `${s / 60}-minute`;
  return `${s}-second`;
}

/** What a stopped learning says, and what it kept. */
export function learnStoppedText(stopped: { epochsFinished: number; epochs: number; reason: string; limit?: number }): string {
  const done = `${stopped.epochsFinished} of ${stopped.epochs} epoch${stopped.epochs === 1 ? "" : "s"}`;
  const why =
    stopped.reason === "time" && stopped.limit
      ? `Stopped at the ${limitWords(stopped.limit)} limit for learning`
      : "Learning stopped";
  return `${why} after ${done}; the weights from those are kept.`;
}
