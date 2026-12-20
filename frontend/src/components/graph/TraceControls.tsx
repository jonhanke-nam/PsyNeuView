/**
 * The Run Timestep bar: step through a run, one timestep at a time.
 *
 * Appears after a model run with execution trace data. Steps forward and
 * back through the run, highlighting the nodes that run at each timestep.
 *
 * #609 (option A): one row, in plain words. "Run Timestep" at its left (it
 * was TRACE); "◀ Timestep 3 of 20 ▶"; "⏮ Trial" and "Trial ⏭"; "Trial 1 of 5 ·
 * timestep 3 of 4 in this trial", both counts at once, so the run | trial
 * switch is gone; "▶ Play" at a remembered speed; and "Stop stepping" in place
 * of a small ✕. The words are in traceWords.ts.
 *
 * #533: the bar is a strip of the layout, never a layer over the graph. It
 * used to float over the foot of the canvas and covered the input nodes
 * while stepping (design principle 3). Now it docks to the top edge of the
 * bottom panel, as part of its frame, under the panel's edge tab (#530); with
 * the panel collapsed it is a strip at the foot of the graph pane, above the
 * collapsed panel's gutter. Either way it takes its own room: nothing is
 * drawn under it.
 */

import { useRunResults } from "@/stores/runResultsStore";
import { OutOfDateNote } from "@/components/common/OutOfDateNote";
import { StoppedNote } from "@/components/common/StoppedNote";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useModelStore } from "@/stores/modelStore";
import { record } from "@/utils/activityLog";
import { PLAY_BASE_MS, PLAY_SPEEDS, playSpeedLabel, usePlaySpeedStore } from "@/stores/playSpeedStore";
import {
  BAR_LABEL,
  BAR_TOOLTIP,
  PLAY_TOOLTIP,
  SPEED_TOOLTIP,
  STOP_LABEL,
  STOP_TOOLTIP,
  playButtonLabel,
  showFullTrialWords,
  timestepCounter,
  trialOf,
  trialPositionParts,
} from "./traceWords";

export interface TraceControlsProps {
  /**
   * Where the bar is docked (#533): "panel", the top of the bottom panel's
   * frame (a rule below it, over the tabs); "canvas", the foot of the graph
   * pane (a rule above it).
   */
  dock: "panel" | "canvas";
  /**
   * Told the bar's height whenever it changes, and 0 when it goes (#533):
   * the bottom panel grows by it, so the panel's own content keeps its room.
   */
  onHeight?: (px: number) => void;
}

/**
 * The bar's buttons, at the bar's own size (#609): 12px text in a 26px row,
 * so every control and its words fit one row in a window like the default
 * (the Button kinds' 13px compact size made the bar wrap). At least 24px
 * tall, the target size (B2).
 */
const BAR_BUTTON: React.CSSProperties = {
  fontSize: "var(--pnv-fs-12)",
  height: 26,
  padding: "0 8px",
  border: "1px solid var(--pnv-border)",
  borderRadius: 4,
  background: "var(--pnv-surface)",
  color: "var(--pnv-text-secondary)",
  cursor: "pointer",
  whiteSpace: "nowrap",
};
/** A bar button, faded and inert-looking while it can't be pressed. */
function barButton(disabled: boolean): React.CSSProperties {
  return disabled ? { ...BAR_BUTTON, opacity: 0.5, cursor: "default" } : BAR_BUTTON;
}
const BAR_PRIMARY: React.CSSProperties = {
  border: "1px solid transparent",
  background: "var(--pnv-primary)",
  color: "var(--pnv-on-primary)",
  fontWeight: 500,
};

export function TraceControls({ dock, onHeight }: TraceControlsProps) {
  // #533: report the bar's height (0 while there is no bar).
  const [barEl, setBarEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!onHeight) return;
    if (!barEl) {
      onHeight(0);
      return;
    }
    const report = () => onHeight(Math.round(barEl.getBoundingClientRect().height));
    report();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(report);
    ro.observe(barEl);
    return () => {
      ro.disconnect();
      onHeight(0);
    };
  }, [barEl, onHeight]);
  const executionTrace = useModelStore((s) => s.executionTrace);
  const traceStep = useModelStore((s) => s.traceStep);
  const setTraceStep = useModelStore((s) => s.setTraceStep);
  const clearTrace = useModelStore((s) => s.clearTrace);
  const trialBoundaries = useModelStore((s) => s.executionTrialBoundaries);
  const debuggerHookAvailable = useModelStore((s) => s.debuggerHookAvailable);
  const autoPlayRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // #674: the run this trace came from is out of date. The bar stays, dimmed,
  // with the note and its one action, so Undo back makes it current again.
  const staleBecause = useRunResults((s) => s.staleBecause);
  const runAgain = useRunResults((s) => s.runAgain);
  const outOfDate = staleBecause.length > 0;

  const totalSteps = executionTrace.length;
  // Trial nav is meaningful only when the backend gave us >1 trial boundary
  // (i.e. the _debugger hook fired BEGINNING_OF_TRIAL across multiple trials).
  // A single-element list means "no per-trial info available" — hide the
  // trial buttons rather than render dead controls.
  const hasTrialNav = trialBoundaries.length > 1;
  const totalTrials = trialBoundaries.length;
  // Index into trialBoundaries that contains the current step. Boundaries
  // are strictly increasing, so the trial is the largest boundary ≤ step.
  const currentTrial = trialOf(traceStep, trialBoundaries);

  const stepForward = useCallback(() => {
    if (traceStep === null || traceStep >= totalSteps - 1) return;
    record("step", `Timestep ${traceStep + 2} of ${totalSteps}`, { step: traceStep + 2, of: totalSteps });
    setTraceStep(traceStep + 1);
  }, [traceStep, totalSteps, setTraceStep]);

  const stepBackward = useCallback(() => {
    if (traceStep === null || traceStep <= 0) return;
    record("step", `Timestep ${traceStep} of ${totalSteps}`, { step: traceStep, of: totalSteps });
    setTraceStep(traceStep - 1);
  }, [traceStep, totalSteps, setTraceStep]);

  // #378 Option B: ⏮/⏭ preserve the within-trial step offset so the user
  // can scrub across trials at the same execution moment ("how does node
  // X look at step 3 of every trial?"). If the target trial has fewer
  // steps than the current offset, clamp to the target's last step.
  const nextTrial = useCallback(() => {
    if (currentTrial === null || currentTrial >= trialBoundaries.length - 1) return;
    const offset = traceStep !== null
      ? traceStep - trialBoundaries[currentTrial]
      : 0;
    const targetStart = trialBoundaries[currentTrial + 1];
    const targetEnd = currentTrial + 2 < trialBoundaries.length
      ? trialBoundaries[currentTrial + 2]
      : totalSteps;
    record("step", `Trial ${currentTrial + 2} of ${totalTrials}`, { trial: currentTrial + 2, of: totalTrials });
    setTraceStep(Math.min(targetStart + offset, targetEnd - 1));
  }, [currentTrial, traceStep, trialBoundaries, totalSteps, setTraceStep]);

  const prevTrial = useCallback(() => {
    if (currentTrial === null || currentTrial <= 0) return;
    const offset = traceStep !== null
      ? traceStep - trialBoundaries[currentTrial]
      : 0;
    const targetStart = trialBoundaries[currentTrial - 1];
    const targetEnd = trialBoundaries[currentTrial];
    record("step", `Trial ${currentTrial} of ${totalTrials}`, { trial: currentTrial, of: totalTrials });
    setTraceStep(Math.min(targetStart + offset, targetEnd - 1));
  }, [currentTrial, traceStep, trialBoundaries, setTraceStep]);

  // #378: user-controllable autoplay speed. Multiplier on the base 400 ms
  // step interval — 2× is twice as fast, 0.5× is half. #609: remembered
  // (Settings ▸ Appearance ▸ Run Timestep ▸ Play speed is the same value).
  const playbackSpeed = usePlaySpeedStore((s) => s.speed);
  const setPlaybackSpeed = usePlaySpeedStore((s) => s.setSpeed);
  // Track whether autoplay is currently running so the speed selector can
  // restart the interval at the new rate without the user having to pause
  // and resume manually.
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  // Single source of "start the autoplay interval at this speed." Returns
  // the interval handle so the caller can stash it.
  const startInterval = useCallback((speed: number) => {
    return setInterval(() => {
      const { traceStep: step, executionTrace: trace } = useModelStore.getState();
      if (step === null || step >= trace.length - 1) {
        if (autoPlayRef.current) clearInterval(autoPlayRef.current);
        autoPlayRef.current = null;
        setIsPlaying(false);
        return;
      }
      useModelStore.getState().setTraceStep(step + 1);
    }, PLAY_BASE_MS / speed);
  }, []);

  const toggleAutoPlay = useCallback(() => {
    if (autoPlayRef.current) {
      clearInterval(autoPlayRef.current);
      autoPlayRef.current = null;
      setIsPlaying(false);
      record("step", "Play stopped");
      return;
    }
    record("step", `Play started at ${playbackSpeed}×`, { speed: playbackSpeed });
    autoPlayRef.current = startInterval(playbackSpeed);
    setIsPlaying(true);
  }, [playbackSpeed, startInterval]);

  // When the user changes speed mid-playback, restart the interval at the
  // new rate. If autoplay isn't running, just stash the new speed for the
  // next press of Auto-play.
  useEffect(() => {
    if (!isPlaying) return;
    if (autoPlayRef.current) clearInterval(autoPlayRef.current);
    autoPlayRef.current = startInterval(playbackSpeed);
  }, [playbackSpeed, isPlaying, startInterval]);

  // Cleanup auto-play on unmount
  useEffect(() => {
    return () => {
      if (autoPlayRef.current) clearInterval(autoPlayRef.current);
    };
  }, []);

  // Step ↔ trial-window math. trialStart/trialEnd bracket the current trial
  // in `executionTrace`; `stepInTrial` is the within-trial step index.
  // #609: both counts show at once, so the run | trial switch (#340) is gone.
  const trialStart = currentTrial !== null ? trialBoundaries[currentTrial] : 0;
  const trialEnd =
    currentTrial !== null && currentTrial < trialBoundaries.length - 1
      ? trialBoundaries[currentTrial + 1]
      : totalSteps;
  const stepInTrial = traceStep !== null ? traceStep - trialStart : null;
  const stepsThisTrial = trialEnd - trialStart;
  const position = hasTrialNav ? trialPositionParts(currentTrial, totalTrials, stepInTrial, stepsThisTrial) : null;

  // #609: when the bar has too little room for one row (a 1280 px window with
  // the code editor open gives it about 960 px; the full words need about
  // 1050), the trial text drops " in this trial" and keeps it in its
  // tooltip. Decided from the bar's own measured width, not the window's:
  // the width one row needs with the full words is the controls' widths, the
  // gaps and the padding, plus the dropped words' width (measured while they
  // were shown) when they are hidden. Hysteresis in showFullTrialWords keeps
  // it from flickering. Still too narrow after that, it wraps between controls.
  const [fullTrialWords, setFullTrialWords] = useState(true);
  const fullTrialWordsRef = useRef(true);
  fullTrialWordsRef.current = fullTrialWords;
  const suffixWidthRef = useRef<number | null>(null);
  const measureFit = useCallback(() => {
    if (!barEl) return;
    const suffixEl = barEl.querySelector<HTMLElement>("[data-trial-suffix]");
    if (suffixEl) suffixWidthRef.current = suffixEl.getBoundingClientRect().width;
    const showing = fullTrialWordsRef.current;
    // Nothing to shorten (no trial text, or no "in this trial" in it): no decision.
    if (!barEl.querySelector("[data-trial-droppable]")) return;
    const cs = getComputedStyle(barEl);
    const gap = parseFloat(cs.columnGap) || 0;
    const padding = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const items = [...barEl.children].filter(
      (c) => getComputedStyle(c).position !== "absolute" && getComputedStyle(c).display !== "none",
    );
    let needed = padding + gap * Math.max(0, items.length - 1);
    for (const c of items) {
      if (!(c as HTMLElement).hasAttribute("data-bar-spacer")) needed += c.getBoundingClientRect().width;
    }
    if (!showing) {
      // The dropped words never measured yet: show them once to measure them
      // (a layout effect, so before the screen is painted).
      if (suffixWidthRef.current === null) {
        setFullTrialWords(true);
        return;
      }
      needed += suffixWidthRef.current;
    }
    const full = showFullTrialWords(barEl.clientWidth, needed, showing);
    if (full !== showing) setFullTrialWords(full);
  }, [barEl]);
  // Every render (the words, Play / Pause and the notes change the widths)...
  useLayoutEffect(() => {
    measureFit();
  });
  // ...and whenever the bar's room changes.
  useEffect(() => {
    if (!barEl || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measureFit());
    ro.observe(barEl);
    return () => ro.disconnect();
  }, [barEl, measureFit]);

  // Click-to-edit on the timestep number. While `editValue` is a string, the
  // span swaps for an input; Enter commits, Escape cancels, blur commits.
  const [editValue, setEditValue] = useState<string | null>(null);

  const startEdit = useCallback(() => {
    if (traceStep === null) return;
    setEditValue(String(traceStep + 1));
  }, [traceStep]);

  const commitEdit = useCallback(() => {
    if (editValue === null) return;
    const n = parseInt(editValue, 10);
    if (!isNaN(n)) {
      const clamped = Math.max(1, Math.min(totalSteps, n));
      setTraceStep(clamped - 1);
    }
    setEditValue(null);
  }, [editValue, totalSteps, setTraceStep]);

  const cancelEdit = useCallback(() => {
    setEditValue(null);
  }, []);

  if (totalSteps === 0) return null;

  return (
    <div
      ref={setBarEl}
      data-testid="trace-bar"
      data-dock={dock}
      data-stale={outOfDate ? "true" : "false"}
      className={outOfDate ? "pnv-out-of-date" : undefined}
      data-pnv-where="Run Timestep bar"
      role="toolbar"
      aria-label={BAR_LABEL}
      style={{
        flex: "0 0 auto",
        background: "var(--pnv-surface)",
        borderTop: dock === "canvas" ? "1px solid var(--pnv-border-faint)" : undefined,
        borderBottom: dock === "panel" ? "1px solid var(--pnv-border-faint)" : undefined,
        padding: "4px 12px",
        display: "flex",
        // One row at the default text size (#609 B3); only a very narrow
        // window wraps it, and then between controls, never inside one.
        flexWrap: "wrap",
        alignItems: "center",
        columnGap: 6,
        rowGap: 4,
        userSelect: "none",
        whiteSpace: "nowrap",
        fontSize: "var(--pnv-fs-12)",
      }}
    >
      {/* #609: the bar's name in words; the tooltip says what a timestep is,
          without PsyNeuLink's internal names. */}
      <span
        data-testid="trace-bar-label"
        style={{ fontWeight: 700, color: "var(--pnv-node-text-strong)", cursor: "help" }}
        data-tip={BAR_TOOLTIP}
      >
        {BAR_LABEL}
      </span>
      {outOfDate && (
        <OutOfDateNote because={staleBecause} onRefresh={runAgain} testId="trace-out-of-date" compact />
      )}
      <StoppedNote testId="trace-stopped" compact />

      {/* #475: on hook-less builds, mark the bar so the missing value pill and
          the estimated trial split are explained in-context rather than read
          as a bug. */}
      {debuggerHookAvailable === false && (
        <span
          style={{
            fontSize: "var(--pnv-fs-10)",
            fontWeight: 600,
            color: "var(--pnv-warning-tag-text)",
            background: "var(--pnv-warning-tint)",
            border: "1px solid var(--pnv-warning-border)",
            borderRadius: 4,
            padding: "1px 5px",
            cursor: "help",
          }}
          data-tip={
            "This PsyNeuLink build has no _debugger hook.\n" +
            "Values at each timestep are unavailable, and trials are split\n" +
            "evenly as an estimate. Switch to the jonhanke-nam fork\n" +
            "(Settings ▸ Developer ▸ PsyNeuLink details) for full support."
          }
        >
          basic
        </span>
      )}

      {hasTrialNav && (
        <button
          type="button"
          onClick={prevTrial}
          disabled={currentTrial === null || currentTrial <= 0}
          style={barButton(currentTrial === null || currentTrial <= 0)}
          data-testid="trace-prev-trial"
          data-tip="Previous trial, at the same timestep within it"
          aria-label="Previous trial"
        >⏮ Trial</button>
      )}

      <button
        type="button"
        onClick={stepBackward}
        disabled={traceStep === null || traceStep <= 0}
        style={barButton(traceStep === null || traceStep <= 0)}
        data-testid="trace-prev-step"
        data-tip="Previous timestep"
        aria-label="Previous timestep"
      >◀</button>

      {/* "Timestep 3 of 20". The number is click-to-edit: click it, type a
          timestep, press Enter to jump (Escape to cancel). Its width is set
          by the total, so the bar doesn't shift as the number changes. */}
      <span
        data-testid="trace-step-counter"
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 4,
          minWidth: `${11 + 2 * String(totalSteps).length}ch`,
          fontWeight: 600,
          fontVariantNumeric: "tabular-nums",
          color: "var(--pnv-text-body)",
        }}
      >
        {editValue !== null ? (
          <>
            Timestep
            <input
              type="number"
              value={editValue}
              aria-label={`Jump to timestep (1 to ${totalSteps})`}
              autoFocus
              onChange={(e) => setEditValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitEdit();
                else if (e.key === "Escape") cancelEdit();
              }}
              onBlur={commitEdit}
              onFocus={(e) => e.target.select()}
              min={1}
              max={totalSteps}
              style={{
                width: `${String(totalSteps).length + 3}ch`,
                fontSize: "var(--pnv-fs-12)",
                fontWeight: 600,
                textAlign: "center",
                padding: "0 2px",
                border: "1px solid var(--pnv-primary)",
                borderRadius: 3,
                outline: "none",
                background: "var(--pnv-surface)",
                color: "var(--pnv-text-body)",
              }}
            />
            of {totalSteps}
          </>
        ) : (
          <span
            onClick={startEdit}
            // Keyboard: Tab reaches the counter, Enter or Space edits it.
            role={traceStep !== null ? "button" : undefined}
            tabIndex={traceStep !== null ? 0 : undefined}
            aria-label={
              traceStep !== null
                ? `${timestepCounter(traceStep, totalSteps)}. Press Enter to jump to a timestep`
                : undefined
            }
            onKeyDown={(e) => {
              if (traceStep === null || (e.key !== "Enter" && e.key !== " ")) return;
              e.preventDefault();
              startEdit();
            }}
            style={{
              cursor: traceStep !== null ? "pointer" : "default",
              textDecoration: traceStep !== null ? "underline dotted var(--pnv-node-text-dim)" : "none",
              textUnderlineOffset: 3,
            }}
            data-tip={traceStep !== null ? "Click to jump to a timestep" : ""}
          >
            {timestepCounter(traceStep, totalSteps)}
          </span>
        )}
      </span>

      <button
        type="button"
        onClick={stepForward}
        disabled={traceStep === null || traceStep >= totalSteps - 1}
        style={barButton(traceStep === null || traceStep >= totalSteps - 1)}
        data-testid="trace-next-step"
        data-tip="Next timestep"
        aria-label="Next timestep"
      >▶</button>

      {hasTrialNav && (
        <button
          type="button"
          onClick={nextTrial}
          disabled={currentTrial === null || currentTrial >= trialBoundaries.length - 1}
          style={barButton(currentTrial === null || currentTrial >= trialBoundaries.length - 1)}
          data-testid="trace-next-trial"
          data-tip="Next trial, at the same timestep within it"
          aria-label="Next trial"
        >Trial ⏭</button>
      )}

      {position && (
        <span
          data-testid="trace-trial-position"
          data-full={fullTrialWords || !position.suffix ? "true" : "false"}
          data-trial-droppable={position.suffix ? "" : undefined}
          data-tip={fullTrialWords || !position.suffix ? undefined : position.short + position.suffix}
          style={{
            color: "var(--pnv-text-muted)",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {position.short}
          {fullTrialWords && position.suffix && <span data-trial-suffix>{position.suffix}</span>}
        </span>
      )}

      {/* Play and Stop stepping at the bar's right end. */}
      <span aria-hidden data-bar-spacer style={{ flex: "1 1 0", minWidth: 0 }} />

      {/* #338: says Play in words (it was a bare ⏵⏵, then Auto-play), and
          Pause while playing. A minimum width keeps the bar from shifting
          when the word changes. */}
      <button
        type="button"
        onClick={toggleAutoPlay}
        data-testid="trace-autoplay"
        data-playing={isPlaying ? "true" : "false"}
        // No aria-pressed: the label itself changes (Play / Pause), and a
        // pressed "Pause" would read as the opposite of what it does.
        style={{ ...BAR_BUTTON, ...BAR_PRIMARY, minWidth: 64 }}
        data-tip={PLAY_TOOLTIP}
      >{playButtonLabel(isPlaying)}</button>

      {/* #378: Play's speed, a multiple of a timestep every 400 ms. Restarts
          the interval mid-play via the effect above. #609: "1× speed", and
          remembered (the same value as Settings ▸ Appearance ▸ Run Timestep). */}
      <select
        data-testid="trace-autoplay-speed"
        aria-label="Play speed"
        value={playbackSpeed}
        onChange={(e) => setPlaybackSpeed(parseFloat(e.target.value))}
        data-tip={SPEED_TOOLTIP}
        style={{
          fontSize: "var(--pnv-fs-12)",
          height: 26,
          padding: "0 2px",
          border: "1px solid var(--pnv-border)",
          borderRadius: 4,
          background: "var(--pnv-surface)",
          color: "var(--pnv-text-secondary)",
          cursor: "pointer",
        }}
      >
        {PLAY_SPEEDS.map((v) => (
          <option key={v} value={v}>{playSpeedLabel(v)}</option>
        ))}
      </select>

      {/* #336 gap 3: the active-nodes list used to live here as
          `word_hidden, color_hi…` — but the canvas highlight already shows
          which nodes ran, and Run state carries the same in text form. */}

      {/* #609 B2: "Stop stepping" in words, a full-size target; it was a
          23 × 21 px ✕ called "Clear trace". */}
      <button
        type="button"
        style={BAR_BUTTON}
        onClick={() => { record("step", "Stopped stepping"); clearTrace(); }}
        data-testid="trace-stop"
        data-tip={STOP_TOOLTIP}
      >{STOP_LABEL}</button>
    </div>
  );
}
