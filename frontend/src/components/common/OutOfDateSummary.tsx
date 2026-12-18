/**
 * Everything out of date, in the status bar (#724, the marimo standard).
 *
 * Shown only while something is out of date, in the diagnostics bar, before
 * the file-watch status: "● 3 out of date: Run results · Learn · show_graph
 * Bring up to date". Each name opens its tab (unfolding the panel if it is
 * folded) and brings its note into view; a view whose tab isn't showing is
 * listed too, marked hidden, so nothing is out of date without you knowing.
 * The count opens a small panel with each view, why it is out of date, and
 * the estimate.
 *
 * **Bring up to date** redoes them in dependency order (Learn before Run, so
 * the run uses the new weights), and asks first when the last durations add
 * up to more than 10 seconds.
 *
 * It sits in the bar's one line and takes no height, so nothing moves when it
 * comes or goes; the names give way first when the window is narrow. Screen
 * readers hear the count change politely. Nothing animates.
 *
 * It only reads what each view already published (`outOfDateStore`); it never
 * checks anything itself.
 */
import { useEffect, useRef, useState } from "react";
import { Button } from "./Button";
import { DialogHeader } from "./dialog/DialogHeader";
import { useDismiss } from "./dialog/useDismiss";
import { INPUT_WORDS } from "@/stores/computedFrom";
import {
  bringUpToDate,
  CONFIRM_OVER_MS,
  countText,
  durationWords,
  estimateMs,
  useOutOfDate,
  type SummaryItem,
  type ViewTab,
} from "@/stores/outOfDateStore";
import { useOutOfDateSummary } from "@/utils/autoRerun";
import { Z_MENU } from "@/constants/zLayers";
import { useModelStore } from "@/stores/modelStore";
import { sectionKey, useSectionFolds } from "@/stores/sectionFoldsStore";

/** Where each view's note is, to bring it into view after opening its tab. */
const NOTE_IDS: Record<string, string> = {
  run: "stale-results-warning",
  learn: "learn-out-of-date",
  showgraph: "show-graph-out-of-date",
};

/** A link in a 16px bar, with a 24px target that takes no extra height. */
const BAR_TARGET = { padding: "6px 3px", margin: "-6px 0", whiteSpace: "nowrap" } as const;

function openView(item: SummaryItem, openTab: ((tab: ViewTab) => void) | null) {
  openTab?.(item.tab);
  // #868: Learn's note is in the Execution tab's Learning section: unfold it.
  if (item.id === "learn") {
    useSectionFolds.getState().setOpen(sectionKey(useModelStore.getState().filePath, "execution.learning"), true);
  }
  // After the tab shows: bring its note into view (no smooth scrolling).
  requestAnimationFrame(() => {
    document.querySelector(`[data-testid="${NOTE_IDS[item.id]}"]`)?.scrollIntoView({ block: "nearest" });
  });
}

export function OutOfDateSummary() {
  const items = useOutOfDateSummary();
  const bringing = useOutOfDate((s) => s.bringing);
  const openTab = useOutOfDate((s) => s.openTab);
  const views = useOutOfDate((s) => s.views);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const ref = useRef<HTMLSpanElement | null>(null);

  const ids = items.map((i) => i.id);
  const estimate = estimateMs(views, ids);
  const canBring = !bringing && items.some((i) => views[i.id]?.ready && views[i.id]?.refresh);

  // The polite announcement: the count, when it changes (and "up to date"
  // once it reaches nothing). Kept mounted, so screen readers hear changes.
  const [announce, setAnnounce] = useState("");
  const lastCount = useRef(0);
  useEffect(() => {
    if (items.length === lastCount.current) return;
    setAnnounce(items.length === 0 ? "Everything is up to date" : countText(items.length));
    lastCount.current = items.length;
  }, [items.length]);

  useEffect(() => {
    if (items.length === 0) {
      setOpen(false);
      setConfirming(false);
    }
  }, [items.length]);

  const close = () => {
    setOpen(false);
    setConfirming(false);
  };
  useDismiss(open, close);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const go = () => {
    close();
    void bringUpToDate();
  };
  const onBring = () => {
    if (estimate !== null && estimate > CONFIRM_OVER_MS && !confirming) {
      setOpen(true);
      setConfirming(true);
      return;
    }
    go();
  };

  const live = (
    <span className="pnv-sr-only" role="status" aria-live="polite" data-testid="out-of-date-announce">
      {announce}
    </span>
  );
  if (items.length === 0) return live;

  return (
    <span
      ref={ref}
      className="out-of-date-zone"
      data-testid="out-of-date-summary"
      data-count={items.length}
      // The diagnostics bar opens on a click anywhere in it; a click here is for this.
      onClick={(e) => e.stopPropagation()}
      style={{
        position: "relative",
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        minWidth: 0,
        marginRight: 8,
        fontSize: "var(--pnv-fs-11)",
        color: "var(--pnv-warning-text)",
      }}
    >
      {live}
      <Button
        kind="link"
        data-testid="out-of-date-count"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-tip="What is out of date, and why"
        onClick={() => setOpen((o) => !o)}
        style={{ ...BAR_TARGET, color: "var(--pnv-warning-text)", display: "inline-flex", alignItems: "center", gap: 5, flex: "none" }}
      >
        <span aria-hidden style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--pnv-warning)", flex: "none" }} />
        {countText(items.length)}:
      </Button>
      <span
        data-testid="out-of-date-names"
        className="out-of-date-names"
        style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: "0 1 auto" }}
      >
        {items.map((item, i) => (
          <span key={item.id}>
            {i > 0 && <span style={{ color: "var(--pnv-text-hint)" }}> · </span>}
            <Button
              kind="link"
              data-testid={`out-of-date-link-${item.id}`}
              data-hidden={item.hidden ? "true" : "false"}
              data-tip={`${item.label}: ${INPUT_WORDS[item.because[0]]}${item.hidden ? " (on a tab not showing)" : ""}. Click to show it.`}
              onClick={() => openView(item, openTab)}
              style={BAR_TARGET}
            >
              {item.label}
            </Button>
            {item.hidden && <span style={{ color: "var(--pnv-text-hint)" }}> (hidden)</span>}
          </span>
        ))}
      </span>
      <Button
        kind="link"
        data-testid="out-of-date-bring"
        disabled={!canBring}
        data-tip={
          bringing
            ? "Bringing everything up to date…"
            : `Redo each, in order${estimate !== null ? `: ${durationWords(estimate)}` : ""}`
        }
        onClick={onBring}
        style={{ ...BAR_TARGET, flex: "none", fontWeight: 600 }}
      >
        {bringing ? "Bringing up to date…" : "Bring up to date"}
      </Button>
      {open && (
        <div
          role="dialog"
          aria-labelledby="out-of-date-popover-title"
          data-testid="out-of-date-popover"
          style={{
            position: "absolute",
            top: "100%",
            right: 0,
            marginTop: 6,
            background: "var(--pnv-surface)",
            border: "1px solid var(--pnv-border-light)",
            borderRadius: 6,
            boxShadow: "var(--pnv-shadow-popover)",
            zIndex: Z_MENU,
            width: 320,
            maxWidth: "calc(100vw - 32px)",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            cursor: "default",
            color: "var(--pnv-text-body)",
          }}
        >
          <DialogHeader title={countText(items.length)} titleId="out-of-date-popover-title" compact onClose={close} />
          <div style={{ padding: "6px 12px 10px", display: "flex", flexDirection: "column", gap: 6, fontSize: "var(--pnv-fs-12)" }}>
            {items.map((item) => (
              <div key={item.id} data-testid={`out-of-date-row-${item.id}`} style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                <Button
                  kind="link"
                  onClick={() => {
                    close();
                    openView(item, openTab);
                  }}
                  style={{ padding: "4px 0", whiteSpace: "nowrap" }}
                >
                  {item.label}
                </Button>
                <span style={{ color: "var(--pnv-text-muted)" }}>
                  {INPUT_WORDS[item.because[0]]}
                  {item.hidden && <span style={{ color: "var(--pnv-text-hint)" }}> · hidden</span>}
                </span>
              </div>
            ))}
            <div style={{ borderTop: "1px solid var(--pnv-border-faint)", paddingTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
              {confirming && estimate !== null ? (
                <>
                  <div data-testid="out-of-date-confirm" style={{ color: "var(--pnv-text-body)", lineHeight: 1.4 }}>
                    This will take {durationWords(estimate)}, from how long each took last time. Bring everything up to date?
                  </div>
                  <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                    <Button kind="secondary" size="slim" onClick={close}>
                      Cancel
                    </Button>
                    <Button kind="primary" size="slim" data-testid="out-of-date-confirm-go" onClick={go}>
                      Bring up to date
                    </Button>
                  </div>
                </>
              ) : (
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ flex: 1, color: "var(--pnv-text-hint)" }}>
                    {estimate !== null ? `Takes ${durationWords(estimate)}.` : "Redoes each, in order."}
                  </span>
                  <Button kind="small" disabled={!canBring} onClick={onBring} data-testid="out-of-date-popover-bring">
                    Bring up to date
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </span>
  );
}
