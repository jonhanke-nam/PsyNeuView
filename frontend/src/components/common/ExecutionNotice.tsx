/**
 * The running-status notice (#882): a card at the bottom right, in the style
 * of the app's other small cards, that stays in view whichever tab or panel
 * is showing. (Bottom right, with the app's other cards: at the bottom left it covered the panel tabs.)
 *
 * While a Run or a Learn goes on (once it has gone on for the setting's
 * "Show the notice after", 0.5 s by default; #906): what is running, how long
 * so far (ticking, in tenths of a second under a minute), how far it has got, its limit
 * and what happens there ("Stops at 2 min unless you keep going"), how long
 * the last time took, Stop (⌘.) and a link to the limit's setting. Close to
 * the limit it asks "Keep going (+2 min)" or "Stop now"; nobody answering,
 * it stops at the limit.
 *
 * When it ends it says what happened ("Finished at 10:42 after 3 min 5 s",
 * "Stopped at the 2-minute limit at 10:41; 6 of 10 trials finished", with
 * Run the rest when that is safe) and closes on its own once it has been in
 * view for the setting's seconds (10 by default, or never), unless it offers
 * something to do. "Finished" shows only for runs of at least the setting's
 * seconds (5 by default); a stop, a limit, an error or Run the rest always
 * shows (#906, endedShows). Settings ▸ Appearance ▸ Execution notice.
 */
import { useEffect, useState, type CSSProperties } from "react";
import { Button } from "./Button";
import { DialogCloseButton } from "./dialog/DialogHeader";
import { openSettings } from "./settings/sections";
import { useShortcutKeys } from "@/shortcuts/useAppShortcuts";
import { useExecutionNoticeSettings } from "@/stores/executionNoticeSettingsStore";
import {
  stopsAtS,
  duration,
  elapsedWords,
  endedShows,
  nearLimit,
  progressWords,
  summary,
  useExecutionNotice,
} from "@/stores/executionNoticeStore";

const card: CSSProperties = {
  position: "fixed",
  right: 16,
  bottom: 40,
  zIndex: 8500,
  width: 380,
  maxWidth: "calc(100vw - 32px)",
  boxSizing: "border-box",
  padding: "10px 12px",
  borderRadius: 8,
  background: "var(--pnv-surface)",
  border: "1px solid var(--pnv-border)",
  boxShadow: "var(--pnv-shadow-dialog)",
  fontSize: "var(--pnv-fs-13)",
  lineHeight: 1.45,
  color: "var(--pnv-text)",
};

const quiet: CSSProperties = { color: "var(--pnv-text-secondary)", fontSize: "var(--pnv-fs-12)" };

export function ExecutionNotice() {
  const going = useExecutionNotice((s) => s.going);
  const ended = useExecutionNotice((s) => s.ended);
  const hidden = useExecutionNotice((s) => s.hidden);
  const actions = useExecutionNotice((s) => s.actions);
  const stopKeys = useShortcutKeys("app.stop");
  const showAfterS = useExecutionNoticeSettings((s) => s.showAfterS);
  const tenths = useExecutionNoticeSettings((s) => s.tenths);
  const finishedMinS = useExecutionNoticeSettings((s) => s.finishedMinS);
  const closeAfterS = useExecutionNoticeSettings((s) => s.closeAfterS);
  const [now, setNow] = useState(() => Date.now());
  // Which one was shown while it went (its startedAt): a quick run that ended
  // before showAfterS doesn't say "Finished" afterwards either.
  const [shownFor, setShownFor] = useState<number | null>(null);

  useEffect(() => {
    // Only the running timer ticks; an ended notice stands still.
    if (!going) return;
    setNow(Date.now());
    // Tenths of a second tick ten times a second; whole seconds, four.
    const id = window.setInterval(() => setNow(Date.now()), tenths ? 100 : 250);
    return () => window.clearInterval(id);
  }, [going, tenths]);

  const elapsedS = going ? (now - going.startedAt) / 1000 : 0;
  const visibleGoing = !!going && !hidden && elapsedS >= showAfterS;
  useEffect(() => {
    if (visibleGoing && going) setShownFor(going.startedAt);
  }, [visibleGoing, going]);

  const offersRest = !!ended && ended.kind === "run" && !!ended.rest?.safe && !!actions.run.runTheRest;
  const asks = !!ended && (offersRest || ended.outcome === "error");
  const endedShown =
    !!ended &&
    endedShows(ended, { offersRest, hidden, wasShown: shownFor != null && shownFor === ended.startedAt, finishedMinS });
  // It closes on its own once it has been in view for closeAfterS with the
  // window in front: someone who left it running and comes back an hour
  // later still finds out what happened. Never, when the setting says so.
  useEffect(() => {
    if (!ended || asks || closeAfterS == null) return;
    let seen = 0;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible" && document.hasFocus()) seen += 1;
      if (seen >= closeAfterS) useExecutionNotice.getState().close();
    }, 1000);
    return () => window.clearInterval(id);
  }, [ended, asks, closeAfterS]);

  if (visibleGoing && going) {
    const verb = going.kind === "run" ? "Running" : "Learning";
    const act = actions[going.kind];
    const near = nearLimit(going, elapsedS);
    const keepFor = going.baseS ? duration(going.baseS) : null;
    return (
      <div role="status" aria-live="polite" data-testid="execution-notice" data-kind={going.kind} style={card}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
          <span style={{ flex: 1 }}>
            <strong data-testid="execution-notice-title">
              {verb} {going.name}
            </strong>
            <span data-testid="execution-notice-elapsed" style={{ ...quiet, marginLeft: 8, fontVariantNumeric: "tabular-nums" }}>
              {elapsedWords(elapsedS, tenths)} so far
              {going.progress && going.progress.total > 0 ? `, ${progressWords(going.kind, going.progress)}` : ""}
            </span>
          </span>
          <DialogCloseButton
            onClick={() => useExecutionNotice.getState().hide()}
            label="Hide"
            title="Hide this notice; it comes back when this ends only if something needs an answer"
            inline
            opacity={0.7}
            testId="execution-notice-dismiss"
          />
        </div>
        <div data-testid="execution-notice-limit" style={quiet}>
          {going.limitS != null
            ? `Stops at ${duration(stopsAtS(going)!)} unless you keep going.`
            : "No time limit."}{" "}
          <Button
            kind="link"
            data-testid="execution-notice-settings"
            data-tip="Settings ▸ General ▸ Running models"
            onClick={() => openSettings("general")}
          >
            Change the limit
          </Button>
        </div>
        {going.estimateS != null && (
          <div data-testid="execution-notice-estimate" style={quiet}>
            Last time it took about {duration(Math.max(1, going.estimateS))}.
          </div>
        )}
        {near ? (
          <div data-testid="execution-notice-ask" style={{ marginTop: 6 }}>
            This {going.kind === "run" ? "run" : "learning"} is close to its {duration(going.limitS!)} limit.
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
              <Button
                kind="secondary"
                data-testid="execution-notice-stop-now"
                disabled={!act.stop}
                data-tip={going.kind === "run" ? "Stop now, keeping the trials that finished" : "Stop now, keeping the weights from the epochs that finished"}
                onClick={() => act.stop?.()}
              >
                Stop now
              </Button>
              <Button
                kind="primary"
                data-testid="execution-notice-keep-going"
                disabled={!act.keepGoing}
                data-tip="Give it more time before the limit stops it"
                onClick={() => act.keepGoing?.()}
              >
                Keep going{keepFor ? ` (+${keepFor})` : ""}
              </Button>
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
            <Button
              kind="secondary"
              data-testid="execution-notice-stop"
              disabled={!act.stop}
              data-tip={`Stop it${stopKeys ? ` (${stopKeys})` : ""}`}
              onClick={() => act.stop?.()}
            >
              Stop
            </Button>
          </div>
        )}
      </div>
    );
  }

  if (ended && endedShown) {
    const verb = ended.kind === "run" ? "Run of" : "Learning";
    return (
      <div role="status" aria-live="polite" data-testid="execution-notice" data-kind={ended.kind} data-outcome={ended.outcome} style={card}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
          <span style={{ flex: 1 }}>
            <strong>
              {verb} {ended.name}
            </strong>
            <div data-testid="execution-notice-summary">{summary(ended)}</div>
            {ended.note && (
              <div data-testid="execution-notice-note" style={quiet}>
                {ended.note}
              </div>
            )}
            {ended.kind === "run" && ended.rest && !ended.rest.safe && ended.rest.why && (
              <div data-testid="execution-notice-rest-why" style={quiet}>
                {ended.rest.why}
              </div>
            )}
          </span>
          <DialogCloseButton
            onClick={() => useExecutionNotice.getState().close()}
            label="Close"
            title="Close this notice"
            inline
            opacity={0.7}
            testId="execution-notice-dismiss"
          />
        </div>
        {offersRest && (
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
            <Button
              kind="primary"
              data-testid="execution-notice-run-rest"
              data-tip={`Run trials ${ended.rest!.from} to ${ended.rest!.total}; no node carries state from one trial to the next, so they give the same answers on their own`}
              onClick={() => {
                actions.run.runTheRest?.();
                useExecutionNotice.getState().close();
              }}
            >
              Run the rest
            </Button>
          </div>
        )}
      </div>
    );
  }
  return null;
}
