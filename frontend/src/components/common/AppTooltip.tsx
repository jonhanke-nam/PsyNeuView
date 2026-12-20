/**
 * The app's own tooltip (#608 decision 10, then everywhere: #662).
 *
 * The browser's tooltip (`title`) is drawn by the operating system: in the
 * Mac app's web view it could be cut off, it shows only on hover, and it
 * can't be styled. This one is drawn in the window, kept inside it (it flips
 * above the control when there is no room below, and slides in from the
 * window's edges), and shows on keyboard focus as well as on hover, so a
 * keyboard user reads the same words (docs/ui-interaction-conventions.md:
 * hovering or focusing a control says what it does).
 *
 * Mounted once, at the root of the app, it listens on the whole document:
 * any element with a `data-tip` gets it. Write `data-tip="…"` where a
 * `title="…"` would have gone; src/tooltipGuard.test.ts fails on a bare
 * `title` on an element. An empty `data-tip=""` means "no tooltip here": a
 * part with its own hover detail (a node's value pill) inside a control
 * that has one. While it shows, the control is described by it
 * (`aria-describedby`). It never takes a click, the pointer or Escape; it goes
 * on the next press, key, scroll, or when the pointer or focus leaves.
 *
 * The same delay everywhere: TOOLTIP_DELAY_MS after the pointer comes to rest
 * on a control; at once when the keyboard focuses it. It fades in, except
 * under Reduce motion (index.css, .pnv-tooltip).
 *
 * Always dark, and plain text, with one exception (#932): a developer
 * tooltip ("Developer tab: …") draws its lead bold in a light purple
 * (DeveloperText.tsx). docs/ui-style-conventions.md has the rule.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Z_MENU } from "@/constants/zLayers";
import { DeveloperText, hasDeveloperLead } from "./DeveloperText";

/** How long the pointer rests before the tooltip shows (keyboard focus: at once). */
export const TOOLTIP_DELAY_MS = 450;
/** The tooltip's id, which a control it describes points to. */
export const TOOLTIP_ID = "pnv-tooltip";
/** The tooltip's distance from the window's edges. */
const MARGIN = 8;

/**
 * Controls drawn by a library, which sets `title` itself: React Flow's zoom
 * and lock buttons. Their `title` is moved to `data-tip`, so they get this
 * tooltip and not the browser's.
 */
export const ADOPTED_TITLES = ".react-flow__controls-button[title]";

/** Move a library control's `title` to `data-tip` (see ADOPTED_TITLES). */
export function adoptTitles(root: ParentNode | null | undefined) {
  root?.querySelectorAll<HTMLElement>(ADOPTED_TITLES).forEach(adoptTitle);
}

function adoptTitle(el: Element) {
  const title = el.getAttribute("title");
  if (title === null) return;
  el.removeAttribute("title");
  if (title && !el.getAttribute("data-tip")) el.setAttribute("data-tip", title);
}

interface Tip {
  text: string;
  target: HTMLElement;
  /** Where the pointer rests, for a line (an arrow): its box is no guide. */
  point?: { x: number; y: number };
}

/** A line or path: the tooltip goes by the pointer rather than below its box. */
const byPointer = (el: Element) => el instanceof SVGGeometryElement;

export function AppTooltip() {
  const [tip, setTip] = useState<Tip | null>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: number | undefined;
    const tipFor = (el: EventTarget | null): HTMLElement | null => {
      if (!(el instanceof Element)) return null;
      const adopted = el.closest(ADOPTED_TITLES);
      if (adopted) adoptTitle(adopted);
      return el.closest("[data-tip]") as HTMLElement | null;
    };
    let pointer = { x: 0, y: 0 };
    const show = (target: HTMLElement, now: boolean) => {
      window.clearTimeout(timer);
      const text = target.getAttribute("data-tip");
      if (!text) {
        setTip(null);
        return;
      }
      const go = () => setTip({ text, target, point: !now && byPointer(target) ? { ...pointer } : undefined });
      if (now) go();
      else timer = window.setTimeout(go, TOOLTIP_DELAY_MS);
    };
    const hide = () => {
      window.clearTimeout(timer);
      setTip(null);
    };
    const move = (e: PointerEvent) => {
      pointer = { x: e.clientX, y: e.clientY };
    };
    const over = (e: PointerEvent) => {
      move(e);
      const t = tipFor(e.target);
      if (t) show(t, false);
      else hide();
    };
    const out = (e: PointerEvent) => {
      const from = tipFor(e.target);
      if (from && from.contains(e.relatedTarget as Node | null)) return;
      hide();
    };
    const focusIn = (e: FocusEvent) => {
      // A node or an arrow takes the focus on its React Flow wrapper; its
      // tooltip is on the shape inside (not a port's handle).
      const inner =
        e.target instanceof Element && e.target.matches(".react-flow__node, .react-flow__edge")
          ? (e.target.querySelector("[data-tip]:not(.react-flow__handle)") as HTMLElement | null)
          : null;
      const t = tipFor(e.target) ?? inner;
      // Only for focus from the keyboard: a click's focus would show it twice.
      if (t && (e.target as Element).matches(":focus-visible")) show(t, true);
    };
    document.addEventListener("pointerover", over);
    document.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("pointerout", out);
    document.addEventListener("focusin", focusIn);
    document.addEventListener("focusout", hide);
    window.addEventListener("pointerdown", hide, true);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("keydown", hide, true);
    window.addEventListener("blur", hide);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerout", out);
      document.removeEventListener("focusin", focusIn);
      document.removeEventListener("focusout", hide);
      window.removeEventListener("pointerdown", hide, true);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("keydown", hide, true);
      window.removeEventListener("blur", hide);
    };
  }, []);

  // A control that leaves the page takes its tooltip with it.
  useEffect(() => {
    if (!tip) return;
    const id = window.setInterval(() => {
      if (!tip.target.isConnected) setTip(null);
    }, 250);
    return () => window.clearInterval(id);
  }, [tip]);

  // Described by it while it shows.
  useEffect(() => {
    if (!tip) return;
    const t = tip.target;
    t.setAttribute("aria-describedby", describedWithTip(t.getAttribute("aria-describedby"), TOOLTIP_ID));
    return () => {
      // Take only the tooltip's id away, from what the control says now: a
      // field that turned invalid while the tip showed has its message's id
      // there too, and restoring the earlier value dropped it (#868).
      const left = describedWithoutTip(t.getAttribute("aria-describedby"), TOOLTIP_ID);
      if (left === null) t.removeAttribute("aria-describedby");
      else t.setAttribute("aria-describedby", left);
    };
  }, [tip]);

  // Below the control, or above it when there is no room; always inside the window.
  useLayoutEffect(() => {
    if (!tip || !boxRef.current) {
      setAt(null);
      return;
    }
    const r = tip.point
      ? new DOMRect(tip.point.x, tip.point.y + 12, 0, 0)
      : tip.target.getBoundingClientRect();
    const b = boxRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = r.left;
    let top = r.bottom + 4;
    if (top + b.height > vh - MARGIN) top = r.top - 4 - b.height;
    left = Math.max(MARGIN, Math.min(left, vw - MARGIN - b.width));
    top = Math.max(MARGIN, Math.min(top, vh - MARGIN - b.height));
    setAt({ left, top });
  }, [tip]);

  return tip
    ? createPortal(
        <div
          ref={boxRef}
          id={TOOLTIP_ID}
          role="tooltip"
          data-testid="app-tooltip"
          className={at ? "pnv-tooltip" : undefined}
          style={{
            position: "fixed",
            left: at?.left ?? 0,
            top: at?.top ?? 0,
            visibility: at ? "visible" : "hidden",
            maxWidth: `min(320px, calc(100vw - ${2 * MARGIN}px))`,
            padding: "5px 8px",
            borderRadius: 4,
            background: "var(--pnv-tooltip-bg)",
            color: "var(--pnv-on-primary)",
            boxShadow: "var(--pnv-shadow-tooltip)",
            fontSize: "var(--pnv-fs-12)",
            lineHeight: 1.35,
            zIndex: Z_MENU + 1,
            pointerEvents: "none",
            whiteSpace: "pre-line",
            overflowWrap: "anywhere",
          }}
        >
          {/* A developer tooltip's lead is bold and light purple (#932); every other tooltip is plain text. */}
          {hasDeveloperLead(tip.text) ? <DeveloperText text={tip.text} on="tooltip" /> : tip.text}
        </div>,
        document.body,
      )
    : null;
}

const describedIds = (value: string | null) => (value ?? "").split(/\s+/).filter(Boolean);

/** A control's aria-describedby with the tooltip's id added. */
export function describedWithTip(value: string | null, tipId: string): string {
  const ids = describedIds(value);
  return ids.includes(tipId) ? ids.join(" ") : [...ids, tipId].join(" ");
}

/** A control's aria-describedby with only the tooltip's id taken away; null when nothing is left. */
export function describedWithoutTip(value: string | null, tipId: string): string | null {
  const ids = describedIds(value).filter((id) => id !== tipId);
  return ids.length > 0 ? ids.join(" ") : null;
}
