/**
 * Drag the bottom panel to dock it (#533).
 *
 * The empty part of the panel's tab bar is a grip: press there and drag, and
 * two drop strips show, along the bottom and the right edge of the area the
 * graph and the panel share. Drop near one to dock the panel there (Bottom:
 * across the foot; Right: beside the graph, which keeps its full height).
 * Dropping anywhere else, or pressing Escape, changes nothing. There is no
 * left dock: the code editor and the Components panel are on the left.
 *
 * It changes the one setting, Settings ▸ Appearance ▸ Panels ▸ Inspector
 * panel position, as the dock button beside it does; the dock button is the
 * keyboard way to do the same. A drag starts only once the pointer has moved
 * DRAG_START_PX, so a press that wobbles a little is just a press, and the
 * tabs, the panel's edge tab and its resize line are not part of the grip.
 */

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { BottomDock } from "@/stores/layoutStore";

/** How far the pointer moves before a press on the grip becomes a drag. */
export const DRAG_START_PX = 6;

/** How near an edge (px) the pointer must be for its strip to light up. */
export const DOCK_REACH_PX = 140;

/** How deep each drop strip is drawn. */
const STRIP_PX = 56;

export const GRIP_TITLE = "Drag to the right or bottom edge to move this panel";

export interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The dock a drop at (`x`, `y`) asks for, in an `area` on screen: the edge
 * (right or bottom) the pointer is within `reach` of, the nearer if both;
 * null when it is near neither, or outside the area.
 */
export function dockTargetAt(x: number, y: number, area: Area, reach: number = DOCK_REACH_PX): BottomDock | null {
  if (x < area.left || x > area.right + reach || y < area.top || y > area.bottom + reach) return null;
  const toRight = Math.abs(area.right - x);
  const toBottom = Math.abs(area.bottom - y);
  const nearRight = toRight <= reach;
  const nearBottom = toBottom <= reach;
  if (nearRight && nearBottom) return toRight <= toBottom ? "right" : "bottom";
  if (nearRight) return "right";
  if (nearBottom) return "bottom";
  return null;
}

/** Whether the pointer has moved far enough from where it went down to start a drag. */
export function isDragStart(dx: number, dy: number, threshold: number = DRAG_START_PX): boolean {
  return Math.hypot(dx, dy) >= threshold;
}

interface Drag {
  area: Area;
  target: BottomDock | null;
}

export function PanelDockGrip({
  dock,
  onDock,
  areaTestId,
}: {
  dock: BottomDock;
  onDock: (d: BottomDock) => void;
  /** The element whose box the panel docks within (the graph and the panel together). */
  areaTestId: string;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    let started = false;
    let current: Drag | null = null;
    const areaOf = (): Area | null => {
      const el = document.querySelector(`[data-testid="${areaTestId}"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    };
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== start.id) return;
      if (!started) {
        if (!isDragStart(ev.clientX - start.x, ev.clientY - start.y)) return;
        const area = areaOf();
        if (!area) return;
        started = true;
        document.body.classList.add("pnv-panel-dragging");
        current = { area, target: null };
      }
      ev.preventDefault();
      if (!current) return;
      const target = dockTargetAt(ev.clientX, ev.clientY, current.area);
      current = { ...current, target };
      setDrag(current);
    };
    const finish = (drop: boolean) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey, true);
      document.body.classList.remove("pnv-panel-dragging");
      cleanup.current = null;
      const target = current?.target ?? null;
      setDrag(null);
      if (drop && started && target && target !== dock) onDock(target);
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId === start.id) finish(true);
    };
    const onCancel = () => finish(false);
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && started) {
        ev.preventDefault();
        ev.stopPropagation();
        finish(false);
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey, true);
    cleanup.current = () => finish(false);
  };

  return (
    <>
      <div
        data-testid="bottom-panel-grip"
        className="pnv-panel-grip"
        data-tip={GRIP_TITLE}
        aria-hidden="true"
        onPointerDown={onPointerDown}
      />
      {drag && <DropStrips area={drag.area} target={drag.target} />}
    </>
  );
}

/** The two drop strips, drawn over everything while a drag is under way. */
function DropStrips({ area, target }: { area: Area; target: BottomDock | null }) {
  const strip = (which: BottomDock): React.CSSProperties => ({
    position: "fixed",
    ...(which === "bottom"
      ? { left: area.left, width: area.right - area.left, top: area.bottom - STRIP_PX, height: STRIP_PX }
      : { left: area.right - STRIP_PX, width: STRIP_PX, top: area.top, height: area.bottom - area.top }),
    zIndex: 9000,
    pointerEvents: "none",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    border: `2px dashed var(--pnv-primary)`,
    borderRadius: 6,
    background:
      target === which
        ? "color-mix(in srgb, var(--pnv-primary) 30%, transparent)"
        : "color-mix(in srgb, var(--pnv-primary) 10%, transparent)",
    color: "var(--pnv-primary-text)",
    fontSize: "var(--pnv-fs-12)",
    fontWeight: 600,
  });
  return (
    <>
      <div data-testid="dock-drop-bottom" data-active={target === "bottom" ? "true" : "false"} style={strip("bottom")}>
        Dock at the bottom
      </div>
      <div data-testid="dock-drop-right" data-active={target === "right" ? "true" : "false"} style={strip("right")}>
        <span style={{ writingMode: "vertical-rl" }}>Dock on the right</span>
      </div>
    </>
  );
}
