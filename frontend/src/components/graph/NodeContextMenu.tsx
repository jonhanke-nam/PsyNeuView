/**
 * Right-click context menu for graph nodes.
 * Provides expand/collapse, inspect, and other node actions.
 * Closes like every other menu (#1289): Escape, or a click anywhere else.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useGraphSettings } from "@/stores/graphSettingsStore";
import { useModelStore } from "@/stores/modelStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { toggleCompositionCollapse, renameNode } from "@/utils/nodeActions";
import { useDismiss } from "@/components/common/dialog/useDismiss";
import { Z_MENU } from "@/constants/zLayers";
import { useMenuInWindow } from "@/components/common/useMenuInWindow";
import { useNodeMenuActions } from "./nodeMenuActions";
import { DisclosureArrow } from "@/components/common/Disclosure";

interface Props {
  nodeId: string;
  nodeLabel: string;
  nodeType: string;
  x: number;
  y: number;
  /**
   * #261: the multi-selection the clicked node is part of. With one, the menu
   * acts on the whole selection ("Delete 3 nodes"), as #261's table says.
   */
  selection?: { id: string; label: string; varName?: string }[];
  /** Delete these nodes, after asking (GraphCanvas's deleteNodes). */
  onDeleteNodes?: (varNames: string[]) => void;
  /** Make this node the whole selection. */
  onSelectOnly?: (nodeId: string) => void;
  onClose: () => void;
}

export function NodeContextMenu({ nodeId, nodeLabel, nodeType, x, y, selection, onDeleteNodes, onSelectOnly, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  // #109: opens upward / leftward near the window's edge, as macOS menus do.
  const { left, top } = useMenuInWindow(ref, x, y);
  const expanded = useGraphSettings((s) => s.expandedNodes.has(nodeLabel));
  const isComposition = nodeType === "compositionNode";
  // A mechanism with type "Composition" is a collapsed composition
  const isCollapsedMechComp = !isComposition && (useModelStore.getState().nodes.find(n => n.id === nodeId)?.data as any)?.type === "Composition";

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as HTMLElement)) {
        onClose();
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [onClose]);
  // Escape closes the menu through the shared stack (#1289) — including
  // while the rename field is open, which is the same as cancelling it.
  useDismiss(true, onClose);

  const handleExpand = useCallback(() => {
    useGraphSettings.getState().toggleExpandedNode(nodeLabel);
    onClose();
  }, [nodeLabel, onClose]);

  const handleInspect = useCallback(() => {
    useModelStore.getState().setSelectedNodeId(nodeId);
    onClose();
  }, [nodeId, onClose]);

  // Start a WhenFinished gesture (#385): arm "pick a node" mode so the user's
  // next canvas click names the node this one waits for. Completes to
  // `comp.scheduler.add_condition(thisNode, pnl.WhenFinished(picked))`.
  const handleWhenFinished = useCallback(() => {
    const node = useModelStore.getState().nodes.find((n) => n.id === nodeId);
    const varName = (node?.data as any)?.varName || nodeId;
    useModelStore.getState().setPendingConditionGesture({
      ownerNodeId: nodeId,
      ownerVarName: varName,
      ownerLabel: nodeLabel,
      conditionType: "WhenFinished",
    });
    onClose();
  }, [nodeId, nodeLabel, onClose]);

  const handleToggleComposition = useCallback(() => {
    // A frame folds, a folded node opens: what is drawn decides (#428).
    void toggleCompositionCollapse(nodeLabel, isComposition ? "fold" : "open");
    onClose();
  }, [nodeLabel, isComposition, onClose]);

  // In-graph rename (#737), routing to the shared rename action used by the
  // Inspector. Offered for nodes backed by a source declaration (have a varName
  // in lineMap) — not view-only nodes, mirroring the inspector's gating.
  const addNotification = useNotificationStore((s) => s.addNotification);
  const lineMap = useModelStore((s) => s.lineMap);
  const varName = (useModelStore.getState().nodes.find((n) => n.id === nodeId)?.data as { varName?: string } | undefined)?.varName;
  const canRename = !!varName && varName in lineMap;
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState(nodeLabel);
  const submitRename = useCallback(async () => {
    if (!varName) return;
    const err = await renameNode(varName, nodeLabel, renameValue);
    if (err) {
      addNotification("error", err);
      return; // keep the input open so the user can pick another name
    }
    onClose();
  }, [varName, nodeLabel, renameValue, addNotification, onClose]);

  return (
    <div
      ref={ref}
      role="menu"
      data-testid="node-context-menu"
      style={{
        position: "fixed",
        left,
        top,
        background: "var(--pnv-surface)",
        border: "1px solid var(--pnv-border-light)",
        borderRadius: 6,
        boxShadow: "var(--pnv-shadow-popover)",
        // A menu: above the walkthrough ring, so its pulse never covers an item.
        zIndex: Z_MENU,
        minWidth: 160,
        // Its own width wherever it opens, so it can be measured and moved
        // inside the window (#109) without wrapping against the edge.
        width: "max-content",
        padding: "4px 0",
        fontSize: "var(--pnv-fs-13)",
      }}
    >
      {selection && selection.length > 1 ? (
        <>
          <SelectionItems
            nodeId={nodeId}
            nodeLabel={nodeLabel}
            selection={selection}
            onDeleteNodes={onDeleteNodes}
            onSelectOnly={onSelectOnly}
            onClose={onClose}
          />
          <ModelActionItems nodeId={nodeId} selectionIds={selection.map((s) => s.id)} onClose={onClose} />
        </>
      ) : renaming ? (
        <div style={{ padding: "6px 10px" }}>
          <input
            autoFocus
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void submitRename();
            }}
            placeholder="New name"
            style={{ width: 160, fontSize: "var(--pnv-fs-13)", padding: "3px 6px", border: "1px solid var(--pnv-primary)", borderRadius: 4 }}
          />
        </div>
      ) : (
        <>
          {!isComposition && !isCollapsedMechComp && (
            <MenuItem onClick={handleExpand}>
              {expanded ? "Collapse Node" : "Expand Node"}
            </MenuItem>
          )}
          {(isComposition || isCollapsedMechComp) && (
            <MenuItem onClick={handleToggleComposition}>
              {isComposition ? "Collapse Composition" : "Expand Composition"}
            </MenuItem>
          )}
          <MenuItem onClick={handleInspect}>Inspect</MenuItem>
          {canRename && (
            <MenuItem onClick={() => { setRenameValue(nodeLabel); setRenaming(true); }}>
              Rename…
            </MenuItem>
          )}
          {!isComposition && !isCollapsedMechComp && (
            <MenuItem onClick={handleWhenFinished}>Runs when… finishes</MenuItem>
          )}
          {/* Model actions (controller #658, learning #657, ports #656), from one list. */}
          <ModelActionItems nodeId={nodeId} selectionIds={[nodeId]} onClose={onClose} />
          {canRename && varName && onDeleteNodes && (
            <MenuItem testId="node-menu-delete" onClick={() => { onClose(); onDeleteNodes([varName]); }}>
              Delete
            </MenuItem>
          )}
        </>
      )}
    </div>
  );
}

/** The menu for a node inside a multi-selection: about all of it (#261). */
function SelectionItems({
  nodeId,
  nodeLabel,
  selection,
  onDeleteNodes,
  onSelectOnly,
  onClose,
}: {
  nodeId: string;
  nodeLabel: string;
  selection: { id: string; label: string; varName?: string }[];
  onDeleteNodes?: (varNames: string[]) => void;
  onSelectOnly?: (nodeId: string) => void;
  onClose: () => void;
}) {
  // Only nodes with a declaration in the file can be deleted from it.
  const deletable = selection.map((s) => s.varName).filter((v): v is string => !!v);
  return (
    <>
      <div
        data-testid="node-menu-selection-count"
        style={{ padding: "4px 14px 6px", fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-secondary)" }}
      >
        {selection.length} nodes selected
      </div>
      {onDeleteNodes && deletable.length > 0 && (
        <MenuItem testId="node-menu-delete" onClick={() => { onClose(); onDeleteNodes(deletable); }}>
          Delete {deletable.length === 1 ? "1 node" : `${deletable.length} nodes`}
        </MenuItem>
      )}
      {onSelectOnly && (
        <MenuItem testId="node-menu-select-only" onClick={() => { onSelectOnly(nodeId); onClose(); }}>
          Select only “{nodeLabel}”
        </MenuItem>
      )}
    </>
  );
}

/**
 * The model actions that apply to what was clicked (#657): "Add learning to
 * this pathway…" and the others in nodeMenuActions.ts, after a separator.
 */
function ModelActionItems({ nodeId, selectionIds, onClose }: { nodeId: string; selectionIds: string[]; onClose: () => void }) {
  const items = useNodeMenuActions({ nodeId, selectionIds });
  if (items.length === 0) return null;
  return (
    <>
      <div role="separator" style={{ height: 1, margin: "4px 0", background: "var(--pnv-border-faint)" }} />
      {items.map(({ action, label }) =>
        action.children ? (
          <SubmenuItems
            key={action.id}
            id={action.id}
            label={label}
            items={action.children({ nodeId, selectionIds })}
            onPick={(run) => {
              onClose();
              run({ nodeId, selectionIds });
            }}
          />
        ) : (
          <MenuItem
            key={action.id}
            testId={`node-menu-${action.id}`}
            onClick={() => {
              onClose();
              action.run({ nodeId, selectionIds });
            }}
          >
            {label}
          </MenuItem>
        ),
      )}
    </>
  );
}

/**
 * An item with a submenu (#656: Add port ▸). Its choices open beneath it,
 * indented, on hover or a click, so the menu stays one panel that fits the
 * window wherever it opened. Escape or a click elsewhere closes the menu.
 */
function SubmenuItems<R>({
  id,
  label,
  items,
  onPick,
}: {
  id: string;
  label: string;
  items: { id: string; label: string; run: R }[];
  onPick: (run: R) => void;
}) {
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;
  return (
    // Opens on hover or a click and stays open: the menu may move to fit the
    // window as it grows, and closing on leave would then make it flicker.
    <div onMouseEnter={() => setOpen(true)}>
      <MenuItem testId={`node-menu-${id}`} onClick={() => setOpen(true)} ariaExpanded={open}>
        <span style={{ display: "flex", justifyContent: "space-between", gap: 16 }}>
          <span>{label}</span>
          <span style={{ color: "var(--pnv-text-faint)", display: "inline-flex" }}><DisclosureArrow open={open} small /></span>
        </span>
      </MenuItem>
      {open &&
        items.map((item) => (
          <MenuItem key={item.id} testId={`node-menu-${id}-${item.id}`} onClick={() => onPick(item.run)} indent>
            {item.label}
          </MenuItem>
        ))}
    </div>
  );
}

function MenuItem({
  onClick,
  testId,
  children,
  indent,
  ariaExpanded,
}: {
  onClick: () => void;
  testId?: string;
  children: React.ReactNode;
  /** A submenu's choice, set in under its item (#656). */
  indent?: boolean;
  ariaExpanded?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      data-testid={testId}
      aria-haspopup={ariaExpanded === undefined ? undefined : "menu"}
      aria-expanded={ariaExpanded}
      style={{
        display: "block",
        width: "100%",
        textAlign: "left",
        padding: indent ? "6px 14px 6px 28px" : "6px 14px",
        border: "none",
        background: "none",
        cursor: "pointer",
        fontSize: "var(--pnv-fs-13)",
        color: "var(--pnv-text-body)",
      }}
      onMouseEnter={(e) => (e.currentTarget.style.background = "var(--pnv-primary-tint)")}
      onMouseLeave={(e) => (e.currentTarget.style.background = "none")}
    >
      {children}
    </button>
  );
}
