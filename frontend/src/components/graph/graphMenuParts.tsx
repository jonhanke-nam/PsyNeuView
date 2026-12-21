/**
 * What the graph toolbar's menus are made of (#607): the menu panel itself,
 * and the rows inside it.
 *
 * Every menu of the graph toolbar (Automatic ▾, Custom ▾, Show ▾, Nodes ▾,
 * Lines ▾, Colors ▾) is a panel under its button that stays open while you
 * tick boxes, so several can be changed in one go. Its button, Escape
 * (useDismiss, called by each menu where it is drawn), a click outside and the × in its header (DialogHeader) close
 * it (docs/dialog-inventory.md). It is position: fixed in document.body, so
 * the graph pane's edges don't clip it and the panel dividers are never
 * drawn across it, and its body scrolls when the window is short.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { DialogHeader } from "@/components/common/dialog/DialogHeader";
import { DeveloperLabel } from "@/components/common/DeveloperBadge";
import { toggleColours } from "@/components/common/toolbarStyles";
import { Z_MENU } from "@/constants/zLayers";

const MARGIN = 8;

interface Placement {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

/** Under the anchor, its left edge on the anchor's, kept inside the window. */
function place(anchor: DOMRect, width: number): Placement {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.min(width, vw - 2 * MARGIN);
  const top = anchor.bottom + 4;
  const left = Math.max(MARGIN, Math.min(anchor.left, vw - w - MARGIN));
  return { top, left, width: w, maxHeight: Math.max(160, vh - top - MARGIN) };
}

/** A menu's open state, and the refs its trigger and panel use. */
export function useGraphMenu() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  // Escape and the × hand the focus back to the button, so a keyboard user
  // carries on from where they opened it.
  const close = useCallback(() => {
    setOpen(false);
    buttonRef.current?.focus();
  }, []);
  return { open, setOpen, close, rootRef, buttonRef };
}

export type GraphMenuState = ReturnType<typeof useGraphMenu>;

/**
 * The panel of a graph toolbar menu, under `anchor` (the menu's button, or
 * for the switch the whole half). `children` may be a function of `close`,
 * for a row that closes the menu as it acts.
 */
export function GraphMenuPanel({
  menu,
  anchor,
  title,
  "data-testid": testId,
  role,
  width = 300,
  children,
}: {
  menu: GraphMenuState;
  anchor?: RefObject<HTMLElement | null>;
  title: string;
  /** Written literally where the menu is used, for docs/dialog-inventory.md's guard. */
  "data-testid": string;
  /** The panel's role, written where the menu is used, as its test id is. */
  role: "dialog";
  width?: number;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const { open, setOpen, close, rootRef } = menu;
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const titleId = `${testId}-title`;

  // A click outside closes it; a click inside (a toggle) does not. In the
  // capture phase: the canvas's pan handler stops a mousedown on the pane
  // from bubbling, and a click on the graph is the likeliest "outside".
  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      // A dialog a row opened (a name to give, a question) is not "outside".
      if ((target as Element).closest?.("[role='dialog'][aria-modal='true']")) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick, true);
    return () => document.removeEventListener("mousedown", onDocClick, true);
  }, [open, rootRef, setOpen]);

  useLayoutEffect(() => {
    if (!open) {
      setPlacement(null);
      return;
    }
    const update = () => {
      const el = anchor?.current ?? rootRef.current;
      if (el) setPlacement(place(el.getBoundingClientRect(), width));
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [open, anchor, rootRef, width]);

  // Opening moves the focus into the panel, so Tab reaches its rows next.
  const shown = open && placement !== null;
  useEffect(() => {
    if (shown) panelRef.current?.focus({ preventScroll: true });
  }, [shown]);

  if (!open || !placement) return null;
  return createPortal(
    <div
      ref={panelRef}
      tabIndex={-1}
      role={role}
      aria-labelledby={titleId}
      data-testid={testId}
      // #607 B11: Tab stays in the panel, going round from the last row to the first.
      onKeyDown={(e) => {
        if (e.key !== "Tab" || !panelRef.current) return;
        const focusable = [...panelRef.current.querySelectorAll<HTMLElement>("button, input, select, [tabindex='0']")].filter(
          (el) => !el.hasAttribute("disabled"),
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        } else if (e.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) {
          e.preventDefault();
          last.focus();
        }
      }}
      style={{
        position: "fixed",
        top: placement.top,
        left: placement.left,
        width: placement.width,
        maxHeight: placement.maxHeight,
        // Above the panel dividers (panel-edge handles, z-index 35), as the
        // main toolbar's menus are (#1391).
        zIndex: Z_MENU,
        outline: "none",
        background: "var(--pnv-surface)",
        border: "1px solid var(--pnv-border)",
        borderRadius: 6,
        boxShadow: "var(--pnv-shadow-popover)",
        display: "flex",
        flexDirection: "column",
        textAlign: "left",
      }}
    >
      <DialogHeader title={title} titleId={titleId} compact onClose={close} />
      <div style={{ overflowY: "auto", padding: "0 12px 10px" }}>
        {typeof children === "function" ? children(() => setOpen(false)) : children}
      </div>
    </div>,
    document.body,
  );
}

/** A toolbar button that opens a menu: "Nodes ▾". */
export function GraphMenuButton({
  menu,
  label,
  tip,
  testId,
}: {
  menu: GraphMenuState;
  label: ReactNode;
  tip: string;
  testId: string;
}) {
  return (
    <button
      ref={menu.buttonRef}
      onClick={() => menu.setOpen((o) => !o)}
      aria-haspopup="dialog"
      aria-expanded={menu.open}
      data-tip={tip}
      data-testid={testId}
      style={{
        fontSize: "var(--pnv-fs-11)",
        padding: "3px 8px",
        ...toggleColours(menu.open),
        borderRadius: 4,
        cursor: "pointer",
        fontWeight: menu.open ? 600 : 400,
        whiteSpace: "nowrap",
      }}
    >
      {label} {"▾"}
    </button>
  );
}

/** A heading over a group of rows, with an optional note after it. */
export function Group({ title, note, children }: { title?: string; note?: string; children: ReactNode }) {
  return (
    <section style={{ marginTop: 8 }}>
      {title && (
        <div
          style={{
            fontSize: "var(--pnv-fs-11)",
            fontWeight: 600,
            color: "var(--pnv-text-secondary)",
            textTransform: "uppercase",
            letterSpacing: 0.4,
            padding: "4px 0",
            borderBottom: "1px solid var(--pnv-border-faint)",
            marginBottom: 2,
          }}
        >
          {title}
          {note && (
            <span style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0, color: "var(--pnv-text-hint)" }}>
              {" "}
              · {note}
            </span>
          )}
        </div>
      )}
      {/* A note with no title stands on its own line (the Show menu's). */}
      {!title && note && (
        <div style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-hint)", padding: "4px 0" }}>{note}</div>
      )}
      {children}
    </section>
  );
}

/** One on/off option: a real checkbox in its label, so the whole row toggles. */
export function Toggle({
  testId,
  label,
  hint,
  checked,
  onChange,
  indent = false,
  disabledReason,
}: {
  testId: string;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  /** Under the row it depends on. */
  indent?: boolean;
  /** Why it can't be changed now; the row says so. */
  disabledReason?: string | null;
}) {
  const disabled = !!disabledReason;
  return (
    <label style={{ ...rowStyle, paddingLeft: indent ? 22 : 0, cursor: disabled ? "default" : "pointer" }} data-tip={disabledReason ?? undefined}>
      <input
        type="checkbox"
        data-testid={testId}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        style={{ margin: "2px 0 0", flexShrink: 0, cursor: disabled ? "default" : "pointer" }}
      />
      <span style={{ minWidth: 0, opacity: disabled ? 0.55 : 1 }}>
        <span style={{ display: "block", fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text)" }}>{label}</span>
        <span style={hintStyle}>{disabledReason ?? hint}</span>
      </span>
    </label>
  );
}

/** An option with a select or slider: its name and hint, the control beside them. */
export function Choice({ label, hint, htmlFor, children }: { label: string; hint: string; htmlFor: string; children: ReactNode }) {
  return (
    <div style={{ ...rowStyle, cursor: "default", alignItems: "center", justifyContent: "space-between" }}>
      <label htmlFor={htmlFor} style={{ minWidth: 0, cursor: "pointer" }}>
        <span style={{ display: "block", fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text)" }}>{label}</span>
        <span style={hintStyle}>{hint}</span>
      </label>
      {children}
    </div>
  );
}

/** A row of small buttons, with what they do under them. */
export function Actions({ hint, children }: { hint: string; children: ReactNode }) {
  return (
    <div style={{ padding: "4px 0" }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{children}</div>
      <div style={{ ...hintStyle, marginTop: 2 }}>{hint}</div>
    </div>
  );
}

/**
 * One choice of several (a style, a custom layout): a radio-like row with a
 * mark for the one in use, its name, an optional tag after the name such as
 * "(default)", and its hint.
 */
export function PickRow({
  testId,
  label,
  tag,
  hint,
  picked,
  developer = false,
  onPick,
  after,
}: {
  testId: string;
  label: string;
  tag?: string;
  hint?: string;
  picked: boolean;
  /** A developer-only choice: in Developer mode's purple, its tip starting "Developer:". */
  developer?: boolean;
  onPick: () => void;
  /** Buttons at the right end of the row (Rename…, Delete…). */
  after?: ReactNode;
}) {
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 4 }}>
      <button
        aria-pressed={picked}
        data-testid={testId}
        data-tip={hint}
        onClick={onPick}
        className="pnv-graph-menu-pick"
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          gap: 8,
          alignItems: "flex-start",
          textAlign: "left",
          padding: "4px 4px",
          border: "none",
          borderRadius: 4,
          background: picked ? "var(--pnv-primary-tint)" : "transparent",
          cursor: "pointer",
          font: "inherit",
        }}
      >
        <span aria-hidden="true" style={{ width: 12, flexShrink: 0, color: "var(--pnv-primary)", fontSize: "var(--pnv-fs-12)" }}>
          {picked ? "●" : ""}
        </span>
        <span style={{ minWidth: 0 }}>
          <span
            style={{
              display: "block",
              fontSize: "var(--pnv-fs-12)",
              color: "var(--pnv-text)",
              fontWeight: picked ? 600 : 400,
            }}
          >
            {/* A developer-only choice (Radial, Force): its name in purple (#856). */}
            {developer ? <DeveloperLabel>{label}</DeveloperLabel> : label}
            {tag && <span style={{ fontWeight: 400, color: "var(--pnv-text-hint)" }}> {tag}</span>}
          </span>
          {hint && <span style={hintStyle}>{hint}</span>}
        </span>
      </button>
      {after}
    </div>
  );
}

/** A row that does something (Rearrange…, Flip up–down), full width, with its hint. */
export function ActionRow({
  testId,
  label,
  hint,
  onClick,
  disabledReason,
  developer = false,
}: {
  testId: string;
  label: string;
  hint: string;
  onClick: () => void;
  disabledReason?: string | null;
  /** A developer-only action: in Developer mode's purple, its tip starting "Developer:" (#856). */
  developer?: boolean;
}) {
  const disabled = !!disabledReason;
  return (
    <button
      data-testid={testId}
      onClick={onClick}
      disabled={disabled}
      aria-disabled={disabled || undefined}
      data-tip={disabledReason ?? hint}
      className="pnv-graph-menu-pick"
      style={{
        display: "block",
        width: "100%",
        textAlign: "left",
        padding: "4px 4px 4px 24px",
        border: "none",
        borderRadius: 4,
        background: "transparent",
        cursor: disabled ? "default" : "pointer",
        font: "inherit",
        opacity: disabled ? 0.55 : 1,
      }}
    >
      <span style={{ display: "block", fontSize: "var(--pnv-fs-12)", color: developer ? "var(--pnv-developer)" : "var(--pnv-text)" }}>{label}</span>
      <span style={hintStyle}>{disabledReason ?? hint}</span>
    </button>
  );
}

export const rowStyle: CSSProperties = {
  display: "flex",
  gap: 8,
  alignItems: "flex-start",
  padding: "3px 0",
  cursor: "pointer",
};

export const hintStyle: CSSProperties = {
  display: "block",
  fontSize: "var(--pnv-fs-11)",
  lineHeight: 1.3,
  color: "var(--pnv-text-muted)",
};

export function selectStyle(enabled: boolean): CSSProperties {
  return {
    fontSize: "var(--pnv-fs-11)",
    padding: "2px 4px",
    border: "1px solid var(--pnv-border)",
    borderRadius: 4,
    background: enabled ? "var(--pnv-surface)" : "var(--pnv-surface-sunken)",
    opacity: enabled ? 1 : 0.5,
    flexShrink: 0,
  };
}
