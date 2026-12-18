/**
 * Status bar — shows a thin animated bar when async operations are in progress.
 * Appears below the notification bar with a pulsing message. It has no spinner
 * of its own: the busy wheel is the one spinner (#222 follow-up).
 *
 * It lies over the top edge of the workspace and takes no room (#533): over
 * the panels' own header rows (the graph's toolbar, the editor's file line),
 * never over the graph. As a row of its own it shrank the canvas while a save
 * or a run was under way, and the graph was re-fitted, twice, each time.
 *
 * A model being opened that is still building after STILL_BUILDING_AFTER_S
 * says so, and offers Cancel, which stops the build (#509): on a slow or busy
 * computer an open can take a while, and the person can wait or give up.
 * A model run does the same after STILL_RUNNING_AFTER_S (#681): Stop stops
 * the run, like Stop run in the Execution tab (one word for it, #882).
 */

import { useEffect, useState } from "react";

import { Button } from "@/components/common/Button";
import { useStatusStore } from "@/stores/statusStore";
import { cancelModelOpen } from "@/utils/modelOpenSequence";
import { STILL_RUNNING_AFTER_S, STILL_RUNNING_MESSAGE, stopRun } from "@/utils/runStop";

/** After this long, an open that is still building says so and offers Cancel (#509). */
export const STILL_BUILDING_AFTER_S = 10;
export const STILL_BUILDING_MESSAGE = "Still building the model (it can take a while on a busy machine)…";

export function StatusBar() {
  const message = useStatusStore((s) => s.message);
  const startedAt = useStatusStore((s) => s.startedAt);
  const opening = useStatusStore((s) => s.opening);
  const runStartedAt = useStatusStore((s) => s.runStartedAt);
  const stopping = useStatusStore((s) => s.stopping);

  // Live elapsed counter (#874): a slow load reads as *working*, not frozen.
  // Ticks ~4x/second so whole seconds update promptly; shown once the op has
  // run long enough to be worth reporting.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if ((!message || startedAt == null) && runStartedAt == null) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [message, startedAt, runStartedAt]);

  // A run still going after a while shows here even when another task's
  // message has come and gone (#681).
  const runS = runStartedAt != null ? (now - runStartedAt) / 1000 : 0;
  const stillRunning = runStartedAt != null && runS >= STILL_RUNNING_AFTER_S;
  if (!message && !stillRunning) return null;

  const elapsedS = stillRunning ? runS : startedAt != null ? (now - startedAt) / 1000 : 0;
  const stillBuilding = opening && elapsedS >= STILL_BUILDING_AFTER_S;
  const shown = stopping ? "Stopping the run…" : stillBuilding ? STILL_BUILDING_MESSAGE : stillRunning ? STILL_RUNNING_MESSAGE : message;

  return (
    <div
      data-testid="status-bar"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        zIndex: 40,
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "5px 16px",
        background: "var(--pnv-primary-tint)",
        borderBottom: "1px solid var(--pnv-primary-tint-border)",
        fontSize: "var(--pnv-fs-12)",
        color: "var(--pnv-primary)",
        animation: "statusPulse 1.5s ease-in-out infinite",
      }}
    >
      <span data-testid="status-message" data-tip={message && shown !== message ? message : undefined}>
        {shown}
      </span>
      {stillBuilding && (
        // A text button, so the bar keeps its height when it appears.
        <Button
          kind="link"
          data-testid="status-cancel-open"
          style={{ textDecoration: "underline" }}
          onClick={() => void cancelModelOpen()}>
          Cancel
        </Button>
      )}
      {stillRunning && !stopping && (
        <Button
          kind="link"
          data-testid="status-cancel-run"
          style={{ textDecoration: "underline" }}
          onClick={() => void stopRun()}>
          Stop
        </Button>
      )}
      {elapsedS >= 0.8 && (
        <span style={{ marginLeft: "auto", fontVariantNumeric: "tabular-nums", opacity: 0.8 }}>
          {elapsedS.toFixed(elapsedS < 10 ? 1 : 0)}s
        </span>
      )}
      <style>{`
        @keyframes statusPulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.7; }
        }
      `}</style>
    </div>
  );
}
