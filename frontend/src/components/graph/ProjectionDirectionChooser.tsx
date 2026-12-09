/**
 * Which way a projection goes (#618), asked only with Settings ▸ General ▸
 * Connecting with a projection set to Either order, when PsyNeuLink can
 * connect the two nodes both ways. Closes like every other menu (#1289):
 * Escape, a click anywhere else, or a pick.
 */
import { useEffect, useRef } from "react";
import { useDismiss } from "@/components/common/dialog/useDismiss";
import { Z_MENU } from "@/constants/zLayers";

export interface Direction {
  sender: string;
  receiver: string;
  senderLabel: string;
  receiverLabel: string;
}

export function ProjectionDirectionChooser({ x, y, projType, options, onPick, onClose }: {
  x: number;
  y: number;
  projType: string;
  options: Direction[];
  onPick: (d: Direction) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as HTMLElement)) onClose();
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [onClose]);
  useDismiss(true, onClose);
  return (
    <div
      ref={ref}
      role="menu"
      data-testid="projection-direction-chooser"
      style={{
        position: "fixed",
        left: Math.min(x, window.innerWidth - 240),
        top: Math.min(y, window.innerHeight - 120),
        background: "var(--pnv-surface)",
        border: "1px solid var(--pnv-border-light)",
        borderRadius: 6,
        boxShadow: "var(--pnv-shadow-popover)",
        zIndex: Z_MENU,
        minWidth: 200,
        padding: "4px 0",
        fontSize: "var(--pnv-fs-13)",
      }}
    >
      <div style={{ padding: "4px 14px 6px", color: "var(--pnv-text-secondary)", fontSize: "var(--pnv-fs-12)" }}>
        Which way does the {projType} go?
      </div>
      {options.map((d) => (
        <button
          key={`${d.sender}->${d.receiver}`}
          role="menuitem"
          data-testid="projection-direction-option"
          onClick={() => onPick(d)}
          style={{
            display: "block",
            width: "100%",
            textAlign: "left",
            padding: "6px 14px",
            border: "none",
            cursor: "pointer",
            fontSize: "var(--pnv-fs-13)",
            color: "var(--pnv-text-body)",
          }}
        >
          {d.senderLabel} → {d.receiverLabel}
        </button>
      ))}
    </div>
  );
}
