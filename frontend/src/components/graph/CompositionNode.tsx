/**
 * Custom React Flow node for nested PsyNeuLink Compositions.
 * Renders as a labeled group container with input/output handles
 * so cross-composition edges can connect to it.
 */

import { memo, useCallback, useLayoutEffect, useRef, useState } from "react";
import { Handle, Position, useStore, ViewportPortal, type NodeProps } from "@xyflow/react";
import { toggleCompositionCollapse, focusComposition, toggleCompositionInset } from "@/utils/nodeActions";
import { useConditionDrop } from "@/utils/dropCondition";
import { useGraphSettings } from "@/stores/graphSettingsStore";
import {
  COMPOSITION_HEADER_ROW,
  compositionButtonCounterScale,
  useCompositionButtonDims,
  type CompositionButtonDims,
} from "@/stores/compositionButtonSizeStore";

interface CompositionPort {
  name: string;
  shape?: number[];
}

interface CompositionData {
  label: string;
  varName: string;
  childCount: number;
  inset?: boolean;
  inputPorts?: CompositionPort[];
  outputPorts?: CompositionPort[];
}

// The frame's three buttons (#194). They were 28 x 26 px, the size of the
// canvas's zoom and Fit controls, and 22 x 16 px before that; their size is
// now a setting, Medium (32 x 30 px) by default (#594,
// stores/compositionButtonSizeStore.ts).
function controlStyle(dims: CompositionButtonDims): React.CSSProperties {
  return {
    cursor: "pointer",
    fontSize: dims.glyph,
    lineHeight: 1,
    minWidth: dims.width,
    height: dims.height,
    padding: "0 6px",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    border: "1px solid var(--pnv-composition-control-border)",
    borderRadius: 4,
    background: "var(--pnv-surface)",
    color: "var(--pnv-composition-control-text)",
    fontWeight: 600,
    boxSizing: "border-box",
  };
}

// Distribute N handles evenly along an edge, leaving margins at the corners.
function portOffsetPct(i: number, count: number): string {
  if (count <= 1) return "50%";
  return `${20 + (i * 60) / (count - 1)}%`;
}

// Above every node and edge in the canvas, selected ones included: selecting a
// node lifts it by 1000, and what is inside it and the edges to those with it.
// It holds only within the canvas's viewport, so panels and menus stay on top.
const CONTROLS_Z_INDEX = 5000;
// The frame's outline, which an offset inside the frame starts after.
const FRAME_BORDER = 2;
// Room between the buttons.
const CONTROLS_GAP = 10;

export const CompositionNode = memo(function CompositionNode({
  id,
  data,
  selected,
  positionAbsoluteX,
  positionAbsoluteY,
}: NodeProps) {
  const d = data as unknown as CompositionData;
  // A frame resized is drawn again, and its buttons with it.
  useStore((s) => s.nodeLookup.get(id)?.measured?.width);
  const headerRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState<{ x: number; y: number } | null>(null);
  // Where the buttons' room in the header is, within the frame. Offsets are
  // unaffected by the canvas's zoom. On every draw, as it costs a read or two.
  useLayoutEffect(() => {
    const header = headerRef.current, room = slotRef.current;
    if (!header || !room) return;
    const x = FRAME_BORDER + header.offsetLeft + room.offsetLeft;
    const y = FRAME_BORDER + header.offsetTop + room.offsetTop;
    setSlot((was) => (was?.x === x && was?.y === y ? was : { x, y }));
  });
  const showNodeNames = useGraphSettings((s) => s.showNodeNames);
  const showNodeElements = useGraphSettings((s) => s.showNodeElements);
  // The flattened and PyTorch views: every composition is a frame of its own
  // there, which changes what two of the buttons can do (#194).
  const flattened = useGraphSettings((s) => s.flat || s.pytorch);
  // #594: Settings ▸ Appearance ▸ Canvas controls ▸ Composition button size.
  const dims = useCompositionButtonDims();
  const buttonStyle = controlStyle(dims);
  // Zoomed out, the buttons stop shrinking at 18, 20 or 24 px on screen, by
  // size (#594): drawn
  // larger by this much, from the header's right end and the row's foot, so
  // they overlay the frame's top edge rather than push anything. 1 at 100% and
  // zoomed in; it changes only while zoomed out, so zooming redraws this frame
  // only then.
  const counterScale = useStore((s) => compositionButtonCounterScale(dims.height, s.transform[2], dims.minScreen));

  const onCollapse = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    void toggleCompositionCollapse(d.label, "fold");
  }, [d.label]);

  const onFocus = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    void focusComposition(d.label);
  }, [d.label]);

  const onInset = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    void toggleCompositionInset(d.label);
  }, [d.label]);

  // INSET frames use a solid border + brighter fill to read as a
  // self-contained framed sub-graph; NESTED stays dashed/translucent (#427).
  const borderColor = selected ? "var(--pnv-selection-border)" : d.inset ? "var(--pnv-composition-inset)" : "var(--pnv-composition-border)";
  // #770: a composition inside another is a node of it, so it takes a
  // condition; its frame lights up with the nodes that can.
  const drop = useConditionDrop({ id, type: "compositionNode", data });
  return (
    <div
      className={drop?.status === "valid" ? "pnv-connect-target" : undefined}
      data-function-target={drop?.status}
      data-tip={drop?.reason ?? undefined}
      style={{
        width: "100%",
        height: "100%",
        borderRadius: 12,
        border: `2px ${d.inset ? "solid" : "dashed"} ${borderColor}`,
        background: d.inset ? "var(--pnv-composition-inset-tint)" : "var(--pnv-composition-tint)",
        boxShadow: d.inset ? "var(--pnv-shadow-frame)" : "none",
        position: "relative",
      }}
    >
      {/* #250: an open frame takes clicks only on its header and border; its
          inside belongs to what's in it, so an arrow or empty canvas there is
          clicked, not the frame. The frame itself is click-through (index.css);
          these bands, the header and the handles take the pointer. */}
      <div className="pnv-frame-grab" aria-hidden style={{ position: "absolute", left: -2, right: -2, top: -2, height: 34 }} />
      <div className="pnv-frame-grab" aria-hidden style={{ position: "absolute", left: -2, width: 10, top: -2, bottom: -2 }} />
      <div className="pnv-frame-grab" aria-hidden style={{ position: "absolute", right: -2, width: 10, top: -2, bottom: -2 }} />
      <div className="pnv-frame-grab" aria-hidden style={{ position: "absolute", left: -2, right: -2, bottom: -2, height: 10 }} />
      {/* Per-CIM-port handles. Edges from the parent graph attach to the
          composition's input_CIM / output_CIM ports by id, so each needs a
          matching Handle or React Flow drops the edge (#644). Fall back to a
          single generic handle per side when no CIM ports are known. */}
      {(d.inputPorts && d.inputPorts.length > 0) ? (
        d.inputPorts.map((port, i) => (
          <Handle
            key={`in-${port.name}`}
            type="target"
            id={port.name}
            position={Position.Left}
            data-tip={port.name}
            style={{
              top: portOffsetPct(i, d.inputPorts!.length),
              background: "var(--pnv-composition)",
              width: 10,
              height: 10,
              border: "2px solid var(--pnv-surface)",
            }}
          />
        ))
      ) : (
        <Handle
          type="target"
          position={Position.Left}
          style={{ background: "var(--pnv-composition)", width: 10, height: 10, border: "2px solid var(--pnv-surface)" }}
        />
      )}

      {(d.outputPorts && d.outputPorts.length > 0) ? (
        d.outputPorts.map((port, i) => (
          <Handle
            key={`out-${port.name}`}
            type="source"
            id={port.name}
            position={Position.Right}
            data-tip={port.name}
            style={{
              top: portOffsetPct(i, d.outputPorts!.length),
              background: "var(--pnv-composition)",
              width: 10,
              height: 10,
              border: "2px solid var(--pnv-surface)",
            }}
          />
        ))
      ) : (
        <Handle
          type="source"
          position={Position.Right}
          style={{ background: "var(--pnv-composition)", width: 10, height: 10, border: "2px solid var(--pnv-surface)" }}
        />
      )}

      {/* Header: label at top-left, the frame's buttons at top-right (#122:
          with the COMPOSITION tag off by default they no longer sit right
          after a short name, where an edge leaving the frame often runs). */}
      <div
        ref={headerRef}
        className="pnv-frame-grab"
        style={{
          position: "absolute",
          top: 8,
          left: 12,
          right: 12,
          display: "flex",
          alignItems: "center",
          gap: 6,
        }}
      >
        {showNodeElements && (
          <span
            style={{
              fontSize: 10,
              fontWeight: 600,
              color: "var(--pnv-on-primary)",
              background: "var(--pnv-composition)",
              padding: "1px 8px",
              borderRadius: 4,
              textTransform: "uppercase",
              letterSpacing: "0.04em",
            }}
          >
            Composition
          </span>
        )}
        {showNodeNames && (
          <span
            // #662: its name and PsyNeuLink type, as on every node.
            data-tip={`${d.label} · Composition`}
            data-testid="composition-frame-name"
            style={{ fontSize: 13, fontWeight: 600, color: "var(--pnv-node-text-strong)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
          >
            {d.label}
          </span>
        )}
        {d.childCount > 0 && (
          <span style={{ fontSize: 10, color: "var(--pnv-text-faint)", whiteSpace: "nowrap", flexShrink: 0 }}>
            ({d.childCount} nodes)
          </span>
        )}
        {/* The buttons' room in the row, so the name stops short of them. They
            are drawn above the canvas (below), exactly here. */}
        {/* #594: as wide as the buttons, but always the row's own height, so
            a larger size never makes the row (or the frame) taller; the
            buttons grow upwards from its foot instead (below). */}
        <div ref={slotRef} aria-hidden style={{ display: "flex", flexShrink: 0, gap: CONTROLS_GAP, marginLeft: "auto", visibility: "hidden" }}>
          {["⤵", ...(flattened ? [] : ["▣"]), "−"].map((glyph) => (
            <span key={glyph} style={{ ...buttonStyle, height: COMPOSITION_HEADER_ROW }}>{glyph}</span>
          ))}
        </div>
      </div>
      {/* The frame's buttons. A projection to or from a member is drawn above
          the frame (React Flow lifts it to the member's level), so one leaving
          through the header lay over a button drawn in the frame, and a press
          selected the edge instead (#209). Drawn here they are above it all. */}
      {slot && (
        <ViewportPortal>
          <div
            className="nodrag nopan"
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              // #594: bottoms level with the row's foot, as they always were;
              // a taller button reaches up into the room above the row.
              // Scaled (zoomed out) about the bottom right, the header's right end.
              transform: `translate(${positionAbsoluteX + slot.x}px, ${positionAbsoluteY + slot.y + COMPOSITION_HEADER_ROW - dims.height}px)${counterScale > 1 ? ` scale(${counterScale})` : ""}`,
              transformOrigin: "100% 100%",
              alignItems: "flex-end",
              zIndex: CONTROLS_Z_INDEX,
              display: "flex",
              gap: CONTROLS_GAP,
              pointerEvents: "all",
            }}
          >
            <button
              onClick={onFocus}
              data-tip="Enter this composition: show only what is inside it (the breadcrumb leads back out)"
              aria-label={`Enter composition ${d.label}`}
              style={buttonStyle}
            >
              ⤵
            </button>
            {/* The flattened and PyTorch views draw every composition as an inset
                frame already, so the toggle has nothing to do there (#194). */}
            {!flattened && (
              <button
                onClick={onInset}
                data-tip={d.inset
                  ? "Shown as an inset: a framed sub-graph laid out on its own. Press to show it nested again"
                  : "Show as an inset: a framed sub-graph laid out on its own"}
                aria-label={`Inset composition ${d.label}`}
                aria-pressed={!!d.inset}
                style={{
                  ...buttonStyle,
                  border: `1px solid ${d.inset ? "var(--pnv-composition-inset)" : "var(--pnv-composition-control-border)"}`,
                  background: d.inset ? "var(--pnv-composition-inset)" : "var(--pnv-surface)",
                  color: d.inset ? "var(--pnv-on-primary)" : "var(--pnv-composition-control-text)",
                }}
              >
                ▣
              </button>
            )}
            <button
              onClick={onCollapse}
              data-tip={flattened
                ? "Collapse this composition to a single node (leaves Nested (all compositions) for the composition's own view)"
                : "Collapse this composition to a single node"}
              aria-label={`Collapse composition ${d.label}`}
              // #418: − stays its own symbol (a graph operation), but says the composition is open.
              aria-expanded={true}
              data-testid="composition-collapse"
              style={buttonStyle}
            >
              −
            </button>
          </div>
        </ViewportPortal>
      )}
    </div>
  );
});
