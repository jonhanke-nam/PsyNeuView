/**
 * #696: while a component is picked up, a faint ghost of the node (its shape
 * and name) follows the pointer over the graph, centred where it would go.
 * Over an existing mechanism it hides, since a click there selects it.
 *
 * Moved by writing its style directly, not by React state, so following the
 * pointer costs no re-render. It never animates (Reduce motion included).
 */
import { type RefObject, useEffect, useRef } from "react";
import { findDefByType } from "@/constants/pnlTypes";

export function PlaceGhost({
  label,
  type,
  container,
}: {
  label: string;
  type: string;
  container: RefObject<HTMLDivElement | null>;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const box = container.current;
    const ghost = ref.current;
    if (!box || !ghost) return;
    const onMove = (e: MouseEvent) => {
      const t = e.target as Element | null;
      const overGraph = !!t?.closest(".react-flow__pane, .react-flow__node");
      const overNode = !!t?.closest(".react-flow__node-mechanismNode");
      if (!overGraph || overNode) {
        ghost.style.display = "none";
        ghost.dataset.hidden = overNode ? "node" : "outside";
        return;
      }
      const r = box.getBoundingClientRect();
      ghost.style.display = "flex";
      ghost.dataset.hidden = "";
      ghost.style.left = `${e.clientX - r.left}px`;
      ghost.style.top = `${e.clientY - r.top}px`;
    };
    const onLeave = () => {
      ghost.style.display = "none";
      ghost.dataset.hidden = "outside";
    };
    box.addEventListener("mousemove", onMove);
    box.addEventListener("mouseleave", onLeave);
    return () => {
      box.removeEventListener("mousemove", onMove);
      box.removeEventListener("mouseleave", onLeave);
    };
  }, [container]);
  const color = findDefByType(type)?.color ?? "var(--pnv-text-hint)";
  return (
    <div
      ref={ref}
      aria-hidden="true"
      data-testid="place-ghost"
      data-hidden="outside"
      style={{
        position: "absolute",
        display: "none",
        transform: "translate(-50%, -50%)",
        zIndex: 15,
        pointerEvents: "none",
        minWidth: 110,
        height: 40,
        padding: "0 16px",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: "50%",
        border: `3px dashed ${color}`,
        background: "var(--pnv-surface)",
        opacity: 0.5,
        fontSize: "var(--pnv-fs-13)",
        fontWeight: 600,
        color: "var(--pnv-text-body)",
        whiteSpace: "nowrap",
      }}
    >
      {label}
    </div>
  );
}
