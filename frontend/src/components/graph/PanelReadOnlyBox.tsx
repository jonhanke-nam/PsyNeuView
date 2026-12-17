/**
 * Why nothing can be added (#767): the code editor's read-only box, in the
 * Components panel. It appears only when someone tries to add a component to a
 * read-only model, by a click, a drag, or Enter or Space on its name; a yellow
 * note used to sit in the panel all the time. The greyed rows still say
 * beforehand that nothing can be added.
 *
 * It lies over the list that was used (the open panel's, or the strip menu's),
 * at the top, or at the foot when the component tried is up there. A shortcut
 * in the icon strip has no room for it, so there it goes beside the strip.
 */

import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { ReadOnlyAnnouncement, ReadOnlyNotice } from "@/components/common/ReadOnlyNotice";
import type { ModelAccess, ReadOnlyReason } from "@/utils/modelAccess";

const EDGE = "2px solid var(--pnv-warning-tag-border)";
/** The list the box lies over: the open panel's, or the strip menu's. */
const PANEL_LIST = "#pnv-palette-body";
const MENU_LIST = '[data-testid="palette-flyout-body"]';
/** What the keyboard is on in a row: its name, or a strip shortcut itself. */
const PICK = '[data-testid="palette-item-pick"]';
/** Beside the strip: as wide as a strip menu. */
const BESIDE_WIDTH = 240;

/** The part of a component's row that takes the keyboard. */
export function pickOf(row: HTMLElement): HTMLElement {
  return row.querySelector<HTMLElement>(PICK) ?? row;
}

function Box({
  access,
  reason,
  tried,
  onClose,
  panel,
  compact,
}: {
  access: ModelAccess;
  reason: ReadOnlyReason;
  tried: HTMLElement;
  onClose: () => void;
  panel: RefObject<HTMLDivElement | null>;
  compact: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<CSSProperties>({ visibility: "hidden" });

  useLayoutEffect(() => {
    const box = ref.current;
    const root = panel.current;
    if (!box || !root) return;
    const put = () => {
      const from = root.getBoundingClientRect();
      const row = tried.getBoundingClientRect();
      const list = tried.closest<HTMLElement>(compact ? MENU_LIST : PANEL_LIST);
      if (!list) {
        // Level with the shortcut, kept within the strip's height.
        const top = Math.max(0, Math.min(row.top - from.top, from.height - box.offsetHeight));
        setPlace({ left: from.width, width: BESIDE_WIDTH, top, border: EDGE });
        return;
      }
      const l = list.getBoundingClientRect();
      const side = { left: l.left - from.left, width: l.width };
      // Never over the component someone just tried to add.
      const atFoot = row.top - l.top < box.offsetHeight;
      setPlace(
        atFoot
          ? { ...side, bottom: from.bottom - l.bottom, borderTop: EDGE }
          : { ...side, top: l.top - from.top, borderBottom: EDGE },
      );
    };
    put();
    // Its words take more lines in a narrower panel.
    const ro = new ResizeObserver(put);
    ro.observe(box);
    ro.observe(root);
    return () => ro.disconnect();
  }, [tried, panel, compact]);

  // Tab goes from the component tried to the box, and Shift+Tab back to it,
  // not through every component listed after it.
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !ref.current) return;
      const first = ref.current.querySelector<HTMLElement>("button");
      const pick = pickOf(tried);
      const to = !e.shiftKey && e.target === pick ? first : e.shiftKey && e.target === first ? pick : null;
      if (!to) return;
      e.preventDefault();
      to.focus();
    };
    const root = panel.current;
    root?.addEventListener("keydown", onKey);
    return () => root?.removeEventListener("keydown", onKey);
  }, [tried, panel]);

  return (
    <ReadOnlyNotice
      testId="palette-read-only-box"
      access={access}
      reason={reason}
      onClose={onClose}
      boxRef={ref}
      // Above a strip menu (36).
      style={{ position: "absolute", boxSizing: "border-box", zIndex: 37, ...place }}
    />
  );
}

export function PanelReadOnlyBox({
  access,
  tried,
  onClose,
  panel,
  compact,
}: {
  access: ModelAccess;
  /** The row or shortcut someone tried to add; null when there is nothing to say. */
  tried: HTMLElement | null;
  onClose: () => void;
  panel: RefObject<HTMLDivElement | null>;
  /** The panel is its icon strip. */
  compact: boolean;
}) {
  return (
    <ReadOnlyAnnouncement testId="palette-read-only-announcement">
      {tried && access.reason && (
        <Box access={access} reason={access.reason} tried={tried} onClose={onClose} panel={panel} compact={compact} />
      )}
    </ReadOnlyAnnouncement>
  );
}
