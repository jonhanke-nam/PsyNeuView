/**
 * Collapsible sidebar palette for adding PsyNeuLink objects to the graph.
 * Features: recursive tree hierarchy, type-ahead search, favorites, recently used.
 * Items can be dragged onto the canvas or clicked to add.
 */

import { isFunctionType, isProjectionType } from "@/constants/pnlTypes";
import { type DragEvent, type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useModelStore } from "@/stores/modelStore";
import { useNotificationStore } from "@/stores/notificationStore";
import {
  PANEL_MIN_WIDTH,
  STRIP_LABELLED_WIDTH,
  STRIP_WIDTH,
  clampPanelWidth,
  panelMaxWidth,
  usePaletteStore,
} from "@/stores/paletteStore";
import { isProtected, usePnlSourceStore } from "@/stores/pnlSourceStore";
import { useEditLockStore } from "@/stores/editLockStore";
import { requestSaveCopy } from "@/utils/saveRequest";
import {
  PNL_TAXONOMY_TREE,
  PANEL_CATEGORIES,
  collectAllDefs,
  findDefByType,
  type PnlObjectDef,
  type TaxonomyNode,
} from "@/constants/pnlTypes";
import {
  READ_ONLY_NOTE,
  categoryTooltip,
  displayName,
  groupPathText,
  itemShown,
  matchesSearch,
  rowFullName,
  rowTooltip,
  searchesFavorites,
  shortcutTooltip,
} from "@/utils/paletteText";
import { CONDITIONS_CATEGORY, conditionDef, conditionsTree, isConditionType } from "@/utils/conditionItems";
import { useConditionCatalogStore } from "@/stores/conditionCatalogStore";
import { useDismiss } from "@/components/common/dialog/useDismiss";
import { iconForCategory, iconForType } from "@/utils/componentIcons";
import { ComponentIcon } from "./ComponentIcon";
import { Button } from "@/components/common/Button";
import { PanelEdgeHandle } from "@/components/common/PanelEdgeHandle";
import { DisclosureArrow } from "@/components/common/Disclosure";
import { usePlaceModeStore } from "@/stores/placeModeStore";
import { RECENT_MAX, countLeaves, recentItems as categoryRecents, treeLevel } from "@/utils/menuSections";

/** #354: the drag is over, dropped or not. */
const endDrag = () => {
  usePaletteStore.getState().setDraggingFunction(null);
  usePaletteStore.getState().setDraggingCondition(null);
};

/** A component, or a condition from the list PsyNeuLink gave (#770). */
const defOf = (type: string): PnlObjectDef | undefined => findDefByType(type) ?? conditionDef(type);


function findNode(id: string, nodes: TaxonomyNode[] = PNL_TAXONOMY_TREE): TaxonomyNode | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    if (n.children) {
      const hit = findNode(id, n.children);
      if (hit) return hit;
    }
  }
  return null;
}

/** The tree with only what is shown: empty groups go too. */
function prune(nodes: TaxonomyNode[], shown: (d: PnlObjectDef) => boolean): TaxonomyNode[] {
  const out: TaxonomyNode[] = [];
  for (const n of nodes) {
    if (n.def && !n.children) {
      if (shown(n.def)) out.push(n);
      continue;
    }
    const children = prune(n.children ?? [], shown);
    if (children.length > 0) out.push({ ...n, children });
  }
  return out;
}

/** #718: one arrow-key step on the panel's edge, and a Shift step, in px. */
const PANEL_KEY_STEP_PX = 16;
const PANEL_KEY_STEP_LARGE_PX = 64;

/** The window's width, followed as it changes (#718: the panel's 40% limit). */
function useWindowWidth(): number {
  const [w, setW] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return w;
}

export function PaletteSidebar() {
  const filePath = useModelStore((s) => s.filePath);
  const addNotification = useNotificationStore((s) => s.addNotification);
  // #624: a model that can't be changed (a PsyNeuLink Library model, or one
  // locked view only): nothing can be added, so the panel says so instead.
  const pnlProtected = usePnlSourceStore((s) => isProtected(s.status));
  const viewOnly = useEditLockStore((s) => s.mode === "viewOnly");
  const readOnly = !!filePath && (pnlProtected || viewOnly);
  // #620: the Advanced group, only with Show advanced components on.
  const showAdvanced = usePaletteStore((s) => s.showAdvanced);
  const unavailable = usePaletteStore((s) => s.unavailable);
  useEffect(() => {
    if (usePaletteStore.getState().unavailable === null) void usePaletteStore.getState().loadAvailability();
  }, []);

  // #770: the conditions are the ones the PsyNeuLink in use has. Until the
  // list comes the category isn't there; being last, it moves nothing.
  const catalog = useConditionCatalogStore((s) => s.catalog);
  useEffect(() => {
    if (!useConditionCatalogStore.getState().catalog) void useConditionCatalogStore.getState().load();
  }, []);

  const isCompact = usePaletteStore((s) => s.isCompact);
  const searchQuery = usePaletteStore((s) => s.searchQuery);
  const favorites = usePaletteStore((s) => s.favorites);
  const recentlyUsed = usePaletteStore((s) => s.recentlyUsed);
  const showRecent = usePaletteStore((s) => s.showRecent);
  const compactFlyoutNodeId = usePaletteStore((s) => s.compactFlyoutNodeId);
  const showStripShortcuts = usePaletteStore((s) => s.showStripShortcuts);
  // #608 decision 3: class names, or short names within a group (a setting).
  const nameMode = usePaletteStore((s) => s.nameMode);

  // #619: the panel's categories (no Ports); #620, #621: only the items
  // that can be added here, with the advanced ones while they are asked for.
  const taxonomy = useMemo(
    () => prune(
      PNL_TAXONOMY_TREE.filter((n) => PANEL_CATEGORIES.includes(n.id))
        .map((n) => (n.id === CONDITIONS_CATEGORY ? conditionsTree(catalog) ?? n : n)),
      (d) => itemShown(d, showAdvanced, unavailable),
    ),
    [showAdvanced, unavailable, catalog],
  );
  const shownDefs = useMemo(() => collectAllDefs(taxonomy), [taxonomy]);

  const filteredItems = useMemo(() => {
    if (!searchQuery.trim()) return null;
    // #608 decision 3: the class name, the short name and the groups match
    // alike, whichever names the panel shows; the panel's own order.
    // #608 decision 11: "favorite" or "favourite" finds the starred ones too.
    const askFavorites = searchesFavorites(searchQuery);
    return shownDefs.filter((item) => matchesSearch(item.type, searchQuery) || (askFavorites && favorites.includes(item.type)));
  }, [searchQuery, shownDefs, favorites]);

  const shownTypes = useMemo(() => new Set(shownDefs.map((d) => d.type)), [shownDefs]);
  const favoriteItems = useMemo(
    () => shownDefs.filter((item) => favorites.includes(item.type)),
    [favorites, shownDefs],
  );

  const recentItems = useMemo(
    () =>
      recentlyUsed
        .filter((type) => shownTypes.has(type))
        .map(defOf)
        .filter(Boolean) as PnlObjectDef[],
    [recentlyUsed, shownTypes],
  );

  // #372: the icon strip's shortcuts, favourites first, then recents, once each.
  const stripShortcuts = useMemo(() => {
    const favTypes = new Set(favoriteItems.map((i) => i.type));
    return [
      ...favoriteItems.map((item) => ({ item, kind: "favourite" as const })),
      ...recentItems.filter((i) => !favTypes.has(i.type)).map((item) => ({ item, kind: "recent" as const })),
    ];
  }, [favoriteItems, recentItems]);

  // #553: never hidden. Folded, it is the icon strip, and the edge tab is
  // always there to open it again.

  const handleAdd = (item: PnlObjectDef, viaKeyboard = false) => {
    if (!filePath) return;
    if (readOnly) {
      addNotification("info", READ_ONLY_NOTE);
      return;
    }
    // #620: this PsyNeuLink can't make it; say why rather than add it.
    const why = usePaletteStore.getState().unavailable?.[item.type];
    if (why) {
      addNotification("info", `${item.type}: ${why}`);
      return;
    }
    // #252: pick it up; the next click on the graph says where it goes.
    // Another component swaps. #717: clicking the picked one again keeps it
    // picked (in Place once too), and the hint bar pulses to say so; Esc,
    // Done and the strip tile are what end placing. From the keyboard, or
    // after a keyboard pick, it is picked up afresh, as before.
    const { armed, setArmed } = usePaletteStore.getState();
    if (armed?.type === item.type && !viaKeyboard && !armed.viaKeyboard) {
      usePaletteStore.getState().closeCompactFlyout();
      usePaletteStore.getState().pulseStillPlacing();
      return;
    }
    const pick = { type: item.type, defaults: item.defaults, label: displayName(item.type, nameMode) };
    // #618: a projection picked up waits for a click on the node that
    // receives it, then one on the node that sends it, from the mouse.
    if (!viaKeyboard || isProjectionType(item.type)) {
      // #608 decision 9: a strip menu closes once something is picked up,
      // with the mouse as from the keyboard, so it isn't left over the graph.
      usePaletteStore.getState().closeCompactFlyout();
      setArmed(pick);
      return;
    }
    // #411: picked up from the keyboard, the graph takes focus to place it.
    // Focus comes back afterwards to the row, or, for a row in a strip menu
    // (which closes now, as a click on the graph closes it), to the menu's
    // category icon.
    const active = document.activeElement as HTMLElement | null;
    const inMenu = active?.closest('[data-testid="palette-compact-flyout"]');
    const returnFocus = inMenu
      ? document.querySelector<HTMLElement>('[data-testid="palette-category"][aria-expanded="true"]')
      : active;
    usePaletteStore.getState().closeCompactFlyout();
    setArmed({ ...pick, viaKeyboard: true, returnFocus });
  };

  const handleDragStart = (e: DragEvent, item: PnlObjectDef) => {
    if (readOnly || usePaletteStore.getState().unavailable?.[item.type]) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData(
      "application/psyneuview-node",
      JSON.stringify({ type: item.type, defaults: item.defaults }),
    );
    e.dataTransfer.effectAllowed = "move";
    // #354: a function dragged goes onto a mechanism; light up those that can take it.
    if (isFunctionType(item.type)) usePaletteStore.getState().setDraggingFunction(item.type);
    if (isConditionType(item.type)) usePaletteStore.getState().setDraggingCondition(item.type);
  };

  // #696: a letter typed anywhere in the panel or a strip menu goes to
  // search: the panel's search box, or the open menu's own.
  const typeToSearch = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key.length !== 1 || e.metaKey || e.ctrlKey || e.altKey || e.key === " ") return;
    const t = e.target as HTMLElement;
    if (t.closest("input, textarea, select, [contenteditable='true']")) return;
    const store = usePaletteStore.getState();
    if (store.isCompact) {
      if (!store.compactFlyoutNodeId) return;
      e.preventDefault();
      store.setFlyoutQuery(store.flyoutQuery + e.key);
      return;
    }
    e.preventDefault();
    store.setSearchQuery(store.searchQuery + e.key);
    e.currentTarget.querySelector<HTMLInputElement>('input[placeholder="Search components…"]')?.focus();
  };

  // #608 decision 1: the strip widens for its labels; the canvas beside it
  // gives up the room (a flex row), so nothing overlaps.
  const stripLabels = usePaletteStore((s) => s.stripLabels);
  const stripWidth = stripLabels ? STRIP_LABELLED_WIDTH : STRIP_WIDTH;
  // #718: the open panel's width is dragged on its edge and remembered,
  // within 220–480 px and 40% of the window (the window can hold it
  // narrower than remembered without forgetting it).
  const panelWidth = usePaletteStore((s) => s.panelWidth);
  const windowWidth = useWindowWidth();
  const openWidth = clampPanelWidth(panelWidth, windowWidth);
  const maxWidth = panelMaxWidth(windowWidth);
  const [resizing, setResizing] = useState(false);
  const dragFrom = useRef(openWidth);
  const width = isCompact ? stripWidth : openWidth;
  const panelResize = {
    valueNow: openWidth,
    valueMin: PANEL_MIN_WIDTH,
    valueMax: maxWidth,
    valueText: `${openWidth} pixels`,
    keyStep: PANEL_KEY_STEP_PX,
    keyStepLarge: PANEL_KEY_STEP_LARGE_PX,
    onDragStart: () => {
      dragFrom.current = openWidth;
      setResizing(true);
    },
    // Followed at once, not remembered until the drag ends.
    onDragMove: (delta: number) =>
      usePaletteStore.getState().setPanelWidth(clampPanelWidth(dragFrom.current + delta, window.innerWidth), false),
    onDragEnd: () => {
      setResizing(false);
      const s = usePaletteStore.getState();
      s.setPanelWidth(s.panelWidth);
    },
    onStep: (delta: number) => usePaletteStore.getState().setPanelWidth(clampPanelWidth(openWidth + delta, window.innerWidth)),
    onReset: () => usePaletteStore.getState().resetPanelWidth(),
  };

  return (
    <div
      data-testid="palette-sidebar"
      data-read-only={readOnly ? "true" : undefined}
      // #624: the add actions are greyed while the model is read only.
      className={readOnly ? "pnv-palette-read-only" : undefined}
      role="complementary"
      aria-label="Palette"
      onKeyDown={typeToSearch}
      data-resizing={resizing ? "true" : undefined}
      style={{
        width,
        // #718: a flex item that keeps its width; the graph beside it gives
        // up or takes the room.
        flexShrink: 0,
        height: "100%",
        background: "var(--pnv-surface-muted)",
        borderRight: "1px solid var(--pnv-border-faint)",
        display: "flex",
        flexDirection: "column",
        overflow: "visible",
        position: "relative",
        // Smooth for a fold, a key or a reset; under the pointer while dragged.
        transition: resizing ? "none" : "width 0.15s ease",
      }}
    >
      {/* #418, #530: the fold between the full panel and the icon strip is
          the panel-edge handle on the right edge, its tab centred top to
          bottom and hanging off the edge: › on the strip shows the full
          panel, ‹ folds it back. #553: the strip is the folded panel, never
          hidden, so the tab is always there; ⌘4 and the View menu do the
          same as it. #718: open, the line resizes the panel: drag it, use
          ←/→ (Shift for more) on it, or double-click it or press Home to
          go back to the default width. The strip is not resizable. */}
      <PanelEdgeHandle
        orientation="vertical"
        foldToward="left"
        expanded={!isCompact}
        onToggle={() => usePaletteStore.getState().toggleOpen()}
        controls="pnv-palette-body"
        collapseLabel="Fold the Components panel to the icon strip"
        expandLabel="Show the full Components panel"
        testId="palette-handle"
        tabTestId={isCompact ? "palette-strip-expand" : "palette-fold"}
        resizeLabel="Components panel width"
        resize={isCompact ? undefined : panelResize}
        // A wider band, so the line is easy to catch (24 px, #718).
        className={isCompact ? undefined : "pnv-handle--wide"}
        // Off the panel's right edge, drawn above the canvas (#530).
        tabSide="after"
        // Over the panel's own border, so the line and the border are one.
        style={{ left: "100%" }}
      />
      {/* Header: the full panel only; the strip has none (#418). */}
      {!isCompact && (
        <div
          style={{
            padding: "8px 12px",
            borderBottom: "1px solid var(--pnv-border-faint)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 4,
            flexShrink: 0,
            // The height it had with the ✕ (22px) in it, so nothing below moves (#553).
            minHeight: 39,
            boxSizing: "border-box",
          }}
        >
          <span style={{ fontSize: "var(--pnv-fs-12)", fontWeight: 600, color: "var(--pnv-text-body)" }}>Components</span>
          {/* #553: no ✕ here. It hid the panel with no tab left to bring it
              back; the edge tab is the panel's one control. */}
        </div>
      )}

      {/* Search bar */}
      {!isCompact && (
        <div style={{ padding: "8px 12px 4px", flexShrink: 0 }}>
          <input
            type="text"
            placeholder="Search components…"
            // Above the panel's resize band (#718, index.css).
            className="pnv-palette-search"
            // #627: a spoken name; the placeholder isn't one.
            aria-label="Search components"
            value={searchQuery}
            onChange={(e) => usePaletteStore.getState().setSearchQuery(e.target.value)}
            style={{
              width: "100%",
              fontSize: "var(--pnv-fs-12)",
              padding: "5px 8px",
              border: "1px solid var(--pnv-border)",
              borderRadius: 4,
              outline: "none",
              background: "var(--pnv-surface)",
              boxSizing: "border-box",
            }}
          />
        </div>
      )}

      {/* #624: nothing can be added to a read-only model. */}
      {readOnly && !isCompact && <ReadOnlyNote />}

      {/* Scrollable content */}
      <div
        id="pnv-palette-body"
        style={{ flex: 1, overflowY: "auto", overflowX: "hidden", padding: isCompact ? (stripLabels ? "4px 2px" : 4) : 0 }}>
        {/* Search results mode */}
        {filteredItems !== null ? (
          <div style={{ padding: isCompact ? 0 : 8 }}>
            {!isCompact && (
              <SectionHeader label={`Results (${filteredItems.length})`} />
            )}
            {filteredItems.length === 0 && !isCompact && (
              <div style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-faint)", padding: "8px 12px" }}>
                No matching components
              </div>
            )}
            {filteredItems.map((item) => (
              <PaletteLeaf
                key={item.type}
                item={item}
                compact={isCompact}
                depth={0}
                // #608 decision 3: where each result sits, in grey.
                groupText={groupPathText(item.type)}
                isFavorite={favorites.includes(item.type)}
                onAdd={handleAdd}
                onDragStart={handleDragStart}
                onToggleFavorite={() => usePaletteStore.getState().toggleFavorite(item.type)}
              />
            ))}
          </div>
        ) : (
          <>
            {/* Favorites */}
            {/* #372: the strip shows these at the bottom, behind a setting. */}
            {!isCompact && favoriteItems.length > 0 && (
              <div style={{ padding: 8 }}>
                <SectionHeader label="Favorites" icon={"\u2605"} />
                {favoriteItems.map((item) => (
                  <PaletteLeaf
                    key={`fav-${item.type}`}
                    item={item}
                    compact={false}
                    depth={0}
                    isFavorite={true}
                    onAdd={handleAdd}
                    onDragStart={handleDragStart}
                    onToggleFavorite={() => usePaletteStore.getState().toggleFavorite(item.type)}
                  />
                ))}
              </div>
            )}

            {/* Recently Used: #706, only with Show recently used components on. */}
            {!isCompact && showRecent && recentItems.length > 0 && (
              <div data-testid="palette-panel-recent" style={{ padding: 8 }}>
                <SectionHeader label="Recent" icon={"\u29D6"} />
                {recentItems.map((item) => (
                  <PaletteLeaf
                    key={`recent-${item.type}`}
                    item={item}
                    compact={false}
                    depth={0}
                    isFavorite={favorites.includes(item.type)}
                    onAdd={handleAdd}
                    onDragStart={handleDragStart}
                    onToggleFavorite={() => usePaletteStore.getState().toggleFavorite(item.type)}
                  />
                ))}
                <div data-testid="palette-recent-divider" role="separator" style={{ margin: "4px 4px 0", borderTop: "1px solid var(--pnv-border)" }} />
              </div>
            )}

            {/* Taxonomy tree */}
            <div style={{ padding: isCompact ? 0 : "4px 0" }}>
              {isCompact ? (
                <>
                  {taxonomy.map((node) => (
                    <CompactCategoryIcon
                      key={node.id}
                      node={node}
                      isActive={compactFlyoutNodeId !== null &&
                        (compactFlyoutNodeId === node.id ||
                         compactFlyoutNodeId.startsWith(node.id + "."))}
                    />
                  ))}
                  {showStripShortcuts && stripShortcuts.length > 0 && (
                    <div data-testid="palette-strip-shortcuts" style={{ marginTop: 6 }}>
                      <StripDivider />
                      {stripShortcuts.map(({ item, kind }) => (
                        <PaletteLeaf
                          key={`strip-${item.type}`}
                          item={item}
                          compact={true}
                          depth={0}
                          isFavorite={kind === "favourite"}
                          shortcut={kind}
                          onAdd={handleAdd}
                          onDragStart={handleDragStart}
                          onToggleFavorite={() => usePaletteStore.getState().toggleFavorite(item.type)}
                        />
                      ))}
                    </div>
                  )}
                </>
              ) : (
                taxonomy.map((node) => (
                  <TreeNode
                    key={node.id}
                    node={node}
                    depth={0}
                    favorites={favorites}
                    onAdd={handleAdd}
                    onDragStart={handleDragStart}
                  />
                ))
              )}
            </div>
          </>
        )}
      </div>
      {isCompact && compactFlyoutNodeId && (
        <CompactFlyout
          nodeId={compactFlyoutNodeId}
          tree={taxonomy}
          readOnly={readOnly}
          favorites={favorites}
          onAdd={handleAdd}
          onDragStart={handleDragStart}
        />
      )}
    </div>
  );
}

/** #624: why nothing can be added, and the way out. */
function ReadOnlyNote() {
  return (
    <div
      data-testid="palette-read-only"
      role="note"
      style={{
        margin: "4px 12px",
        padding: "6px 8px",
        fontSize: "var(--pnv-fs-11)",
        color: "var(--pnv-warning-tag-text)",
        background: "var(--pnv-warning-tint)",
        border: "1px solid var(--pnv-warning-tag-border)",
        borderRadius: 4,
        display: "flex",
        alignItems: "baseline",
        gap: 6,
        flexWrap: "wrap",
        flexShrink: 0,
      }}
    >
      <span>{READ_ONLY_NOTE}</span>
      <Button kind="link" data-testid="palette-save-copy" onClick={requestSaveCopy} style={{ whiteSpace: "nowrap" }}>
        Save a copy…
      </Button>
    </div>
  );
}

/**
 * The folding tree, row by row: the open panel's, and (#706) a strip menu's,
 * which is the same tree rooted at one category, so the two can't drift.
 */
function TreeNode({
  node,
  depth,
  favorites,
  onAdd,
  onDragStart,
  isCategory = depth === 0,
  label = node.label,
}: {
  node: TaxonomyNode;
  /** #706: the row's name: "Modulatory › Control" for a merged group. */
  label?: string;
  depth: number;
  favorites: string[];
  onAdd: (item: PnlObjectDef, viaKeyboard?: boolean) => void;
  onDragStart: (e: DragEvent, item: PnlObjectDef) => void;
  /**
   * A category row (the open panel's top level). #706: a strip menu's tree
   * starts below its category, whose name heads the menu, so its groups are
   * drawn as groups from the left edge.
   */
  isCategory?: boolean;
}) {
  const expandedNodes = usePaletteStore((s) => s.expandedNodes);
  const isExpanded = expandedNodes.has(node.id);

  // Leaf node — render as draggable item
  if (node.def && !node.children) {
    return (
      <PaletteLeaf
        item={node.def}
        compact={false}
        depth={depth}
        isFavorite={favorites.includes(node.def.type)}
        onAdd={onAdd}
        onDragStart={onDragStart}
        onToggleFavorite={() => usePaletteStore.getState().toggleFavorite(node.def!.type)}
      />
    );
  }

  // #608 decision 4: a group with one component is still a group ("Selection",
  // with OneHot in it), so groups and components never look alike.
  // #706: every group is a fold; an open one lists its components, then its
  // groups (#707).
  const isTopLevel = isCategory;
  // #706: the arrows fold (Left) and unfold (Right) a group, as in a tree;
  // Right on an open group, and Left on a closed one, move in and out.
  const onFoldKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    e.stopPropagation();
    const store = usePaletteStore.getState();
    const row = e.currentTarget;
    if (e.key === "ArrowRight") {
      if (!isExpanded) store.expandNode(node.id);
      else row.parentElement?.querySelector<HTMLElement>(":scope > div [data-flyout-item]")?.focus();
      return;
    }
    if (isExpanded) store.collapseNode(node.id);
    else row.parentElement?.parentElement?.closest<HTMLElement>("[data-tree-group]")?.querySelector<HTMLElement>(":scope > button")?.focus();
  };

  return (
    <div data-tree-group={node.id}>
      <button
        onClick={() => usePaletteStore.getState().toggleNode(node.id)}
        onKeyDown={onFoldKey}
        aria-expanded={isExpanded}
        className="pnv-disclosure-toggle"
        data-testid="palette-tree-group"
        data-node-id={node.id}
        // #706: a row the menu's Up and Down arrows stop on.
        data-flyout-item=""
        style={{
          display: "flex",
          alignItems: "center",
          gap: 4,
          width: "100%",
          padding: `${isTopLevel ? 6 : 3}px 12px`,
          paddingLeft: 12 + depth * 12,
          border: "none",
          background: "none",
          cursor: "pointer",
          fontSize: isTopLevel ? 11 : 11,
          color: isTopLevel ? "var(--pnv-text-body)" : "var(--pnv-text-muted)",
          fontWeight: isTopLevel ? 700 : 600,
          textAlign: "left",
          textTransform: isTopLevel ? "uppercase" : "none",
          letterSpacing: isTopLevel ? "0.05em" : "normal",
        }}
      >
        {/* #418: the standard row arrow, turned; the row says whether it is open. */}
        {/* line: the 15px line the old ▶ glyph gave the row, so rows keep their height. */}
        <DisclosureArrow open={isExpanded} small line={15} />
        {label}
        {!isTopLevel && node.children && (
          <span style={{ fontSize: "var(--pnv-fs-9)", color: "var(--pnv-text-faint)", marginLeft: 4 }}>
            ({countLeaves(node)})
          </span>
        )}
      </button>
      {isExpanded && (node.children?.length ?? 0) > 0 && (
        <div role="group" aria-label={label} data-testid="palette-tree-children">
          <TreeLevelView node={node} depth={depth + 1} favorites={favorites} onAdd={onAdd} onDragStart={onDragStart} />
        </div>
      )}
    </div>
  );
}

/**
 * #706: one level of the tree (utils/menuSections.ts), the same in the open
 * panel and the strip's menus: its components first, then each group as a
 * ▸ fold (#707). No headings: the fold rows say where things sit.
 */
function TreeLevelView({
  node,
  depth,
  favorites,
  onAdd,
  onDragStart,
}: {
  node: TaxonomyNode;
  depth: number;
  favorites: string[];
  onAdd: (item: PnlObjectDef, viaKeyboard?: boolean) => void;
  onDragStart: (e: DragEvent, item: PnlObjectDef) => void;
}) {
  const level = treeLevel(node);
  return (
    <>
      {level.items.map((leaf) => (
        <PaletteLeaf
          key={leaf.id}
          item={leaf.def!}
          compact={false}
          depth={depth}
          isFavorite={favorites.includes(leaf.def!.type)}
          isDefault={leaf.id === level.baseId}
          onAdd={onAdd}
          onDragStart={onDragStart}
          onToggleFavorite={() => usePaletteStore.getState().toggleFavorite(leaf.def!.type)}
        />
      ))}
      {level.groups.map((g) => (
        <TreeNode
          key={g.id}
          node={g.node}
          label={g.label}
          depth={depth}
          isCategory={false}
          favorites={favorites}
          onAdd={onAdd}
          onDragStart={onDragStart}
        />
      ))}
    </>
  );
}

/**
 * #706: a strip menu's Recent section (its category's recently used
 * components), shown only with Show recently used components on, above the
 * tree with a divider below.
 */
function RecentSection({
  category,
  favorites,
  onAdd,
  onDragStart,
}: {
  category: TaxonomyNode;
  favorites: string[];
  onAdd: (item: PnlObjectDef, viaKeyboard?: boolean) => void;
  onDragStart: (e: DragEvent, item: PnlObjectDef) => void;
}) {
  const show = usePaletteStore((s) => s.showRecent);
  const recent = usePaletteStore((s) => s.recentlyUsed);
  const log = usePaletteStore((s) => s.recentLog);
  const rule = usePaletteStore((s) => s.recentRule);
  if (!show) return null;
  // #706: "the last N" counts within this category; the time and session
  // rules have already picked the list, newest first, 10 at most.
  const rows = rule.mode === "count"
    ? categoryRecents(category, log.map((e) => e.type), rule.count)
    : categoryRecents(category, recent, RECENT_MAX);
  if (rows.length === 0) return null;
  return (
    <div role="group" aria-labelledby="pnv-menu-heading-recent" data-testid="palette-section" data-section="recent">
      <MenuHeading id="pnv-menu-heading-recent" label="Recent" depth={0} />
      {rows.map((leaf) => (
        <PaletteLeaf
          key={leaf.id}
          item={leaf.def!}
          compact={false}
          depth={0}
          isFavorite={favorites.includes(leaf.def!.type)}
          onAdd={onAdd}
          onDragStart={onDragStart}
          onToggleFavorite={() => usePaletteStore.getState().toggleFavorite(leaf.def!.type)}
        />
      ))}
      <div data-testid="palette-recent-divider" role="separator" style={{ margin: "4px 12px", borderTop: "1px solid var(--pnv-border)" }} />
    </div>
  );
}

/** #695: a section's heading, naming the kind of what sits under it. */
function MenuHeading({ id, label, depth }: { id: string; label: string; depth: number }) {
  return (
    <div
      id={id}
      data-testid="palette-section-heading"
      style={{
        fontSize: "var(--pnv-fs-10)",
        fontWeight: 600,
        color: "var(--pnv-text-hint)",
        padding: "6px 12px 2px",
        paddingLeft: 12 + depth * 12,
        textTransform: "uppercase",
        letterSpacing: "0.05em",
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
      }}
    >
      {label}
    </div>
  );
}

function PaletteLeaf({
  item,
  compact,
  depth,
  isFavorite,
  isDefault = false,
  groupText,
  shortcut,
  onAdd,
  onDragStart,
  onToggleFavorite,
}: {
  item: PnlObjectDef;
  compact: boolean;
  depth: number;
  isFavorite: boolean;
  isDefault?: boolean;
  /** #608 decision 3: a search result's groups, shown in grey after its name. */
  groupText?: string;
  /** #372: a shortcut in the icon strip, which the tooltip names. */
  shortcut?: "favourite" | "recent";
  onAdd: (item: PnlObjectDef, viaKeyboard?: boolean) => void;
  onDragStart: (e: DragEvent, item: PnlObjectDef) => void;
  onToggleFavorite: () => void;
}) {
  // #252: picked up and waiting to be put on the graph.
  // #387: shaded and outlined in the selection colours (index.css, keyed
  // on data-armed), like the open category's strip icon.
  const armed = usePaletteStore((s) => s.armed?.type === item.type);
  // #283: the component's icon, in its type colour. The text glyph is only a
  // fallback; componentIcons.test.ts checks every item has an icon.
  const icon = iconForType(item.type);
  // #620: listed, greyed, when this PsyNeuLink can't make it.
  const unavailableWhy = usePaletteStore((s) => s.unavailable?.[item.type]);
  const nameMode = usePaletteStore((s) => s.nameMode);
  if (compact) {
    // #626: how to place it depends on its kind (utils/paletteText.ts).
    const title = unavailableWhy
      ? `${item.type} — ${unavailableWhy}`
      : shortcut ? shortcutTooltip(item, shortcut) : rowTooltip(item);
    return (
      <div
        draggable
        onDragStart={(e) => onDragStart(e, item)}
        onDragEnd={endDrag}
        onClick={() => onAdd(item)}
        // A strip icon is a button to the keyboard too: Tab reaches it, and
        // Enter or Space picks it up as a click does.
        role="button"
        tabIndex={0}
        onKeyDown={(e) => activateOnKey(e, () => onAdd(item, true))}
        aria-label={title}
        data-testid="palette-item"
        // #608 decision 10: the panel's own tooltip, kept in the window.
        data-tip={title}
        data-type={item.type}
        data-shortcut={shortcut}
        data-unavailable={unavailableWhy ? "true" : undefined}
        data-armed={armed ? "true" : undefined}
        aria-pressed={armed}
        className="pnv-palette-tile"
        style={{
          width: 32,
          height: 32,
          margin: "2px auto",
          borderRadius: 4,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: "grab",
          fontSize: "var(--pnv-fs-11)",
          fontWeight: 700,
          color: item.color,
          userSelect: "none",
        }}
      >
        {icon ? <ComponentIcon icon={icon} size={16} color={item.color} /> : item.icon}
      </div>
    );
  }

  // #608 decision 3: the class name, or its short name (a setting).
  const shownName = displayName(item.type, nameMode);
  return (
    <div
      draggable
      onDragStart={(e) => onDragStart(e, item)}
      onDragEnd={endDrag}
      onClick={() => onAdd(item)}
      data-testid="palette-item"
      data-type={item.type}
      data-armed={armed ? "true" : undefined}
      data-unavailable={unavailableWhy ? "true" : undefined}
      className="pnv-palette-row"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "4px 12px",
        paddingLeft: 12 + (depth + 1) * 12,
        // #627: at least 24 px tall whatever the font, so each row's 24 px
        // favourite-star hit area (pnv-hit-24) has its own 24 px and no
        // neighbour's overlaps it. The Mac's fonts already give 24 px.
        minHeight: 24,
        boxSizing: "border-box",
        cursor: "grab",
        userSelect: "none",
        borderRadius: 4,
        fontSize: "var(--pnv-fs-12)",
      }}
      // #622: the name in full, for when the row cuts it short; #626: then
      // how to place it, which depends on its kind. #608 decision 10: the
      // app's own tooltip (AppTooltip), which stays in the window and
      // shows on keyboard focus too. #620: or why it can't be added.
      data-tip={unavailableWhy ? `${rowFullName(item, isDefault)} — ${unavailableWhy}` : rowTooltip(item, isDefault)}
    >
      {/* Icon, centred where the 8px colour dot was, taking the dot's width in
          the row (the negative margins) so the labels stay where they were. */}
      {icon ? (
        <ComponentIcon icon={icon} size={14} color={item.color} style={{ margin: "0 -3px" }} />
      ) : (
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: "50%",
            background: item.color,
            flexShrink: 0,
          }}
        />
      )}
      {/* Label. #411: the name is what the keyboard picks up: Tab reaches it,
          Enter or Space picks it up (as a click on the row does), and the
          arrows move between the names in a strip menu. Not a <button>: the
          star beside it is one, and a button can't hold a button; a span
          also leaves the row's drag and hover exactly as they were. */}
      <span
        role="button"
        tabIndex={0}
        aria-pressed={armed}
        data-testid="palette-item-pick"
        data-flyout-item=""
        onKeyDown={(e) => activateOnKey(e, () => onAdd(item, true))}
        // #622: the name gives way (an ellipsis; the row's tooltip has it in
        // full), never the base tag beside it.
        style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "baseline", color: "var(--pnv-text-body)" }}
      >
        <span
          data-testid="palette-item-name"
          style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
        >
          {shownName}
        </span>
        {/* #622: the base marker is a small tag that keeps its full width.
            Its line height is under the name's, so the row keeps its height. */}
        {groupText && (
          <span
            data-testid="palette-item-group"
            style={{
              marginLeft: 6,
              minWidth: 0,
              flexShrink: 1000,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              fontSize: "var(--pnv-fs-11)",
              color: "var(--pnv-text-hint)",
            }}
          >
            {groupText}
          </span>
        )}
        {isDefault && (
          <span
            data-testid="palette-base-tag"
            className="pnv-palette-base-tag"
          >
            base
          </span>
        )}
      </span>
      {/* Favourite star (#372): the empty star shows on hover or keyboard
          focus only (index.css .pnv-fav-star); a starred row keeps a small
          filled star. */}
      <Button
        kind="link"
        // #627: pnv-hit-24 gives the 14 px star a 24 px hit area; it looks the same.
        className="pnv-fav-star pnv-hit-24"
        data-testid="palette-fav-star"
        data-starred={isFavorite ? "true" : "false"}
        // #608 decision 11: "Favorites" (US), as everywhere in the panel.
        aria-label={isFavorite ? `Remove ${item.type} from Favorites` : `Add ${item.type} to Favorites`}
        aria-pressed={isFavorite}
        data-tip={isFavorite ? "Remove from Favorites" : "Add to Favorites"}
        draggable={false}
        onClick={(e) => {
          e.stopPropagation();
          onToggleFavorite();
        }}
        style={{
          fontSize: isFavorite ? "var(--pnv-fs-11)" : "var(--pnv-fs-13)",
          color: isFavorite ? "var(--pnv-favorite)" : "var(--pnv-text-faint)",
          textDecoration: "none",
          // #627: a whole-pixel box whatever the font draws the star with, so
          // it sits at the row's centre and its 24 px hit area (pnv-hit-24)
          // fills the row exactly; a font's fractional line no longer lets the
          // next row's hit area take a pixel of this one.
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          height: 14,
          lineHeight: "14px",
          padding: 0,
          flexShrink: 0,
        }}
      >
        {isFavorite ? "\u2605" : "\u2606"}
      </Button>
    </div>
  );
}

function SectionHeader({ label, icon }: { label: string; icon?: string }) {
  return (
    <div
      style={{
        fontSize: "var(--pnv-fs-10)",
        fontWeight: 600,
        color: "var(--pnv-text-hint)",
        padding: "4px 12px 2px",
        textTransform: "uppercase",
        letterSpacing: "0.05em",
        display: "flex",
        alignItems: "center",
        gap: 4,
      }}
    >
      {icon && <span>{icon}</span>}
      {label}
    </div>
  );
}

/**
 * A thin line keeps the strip's shortcuts apart from the category menus
 * (#372; the strip's headings went with #628).
 */
function StripDivider() {
  return (
    <div
      data-testid="palette-strip-divider"
      role="separator"
      aria-label="Recent and favourite components"
      style={{ margin: "2px 4px 4px", borderTop: "1px solid var(--pnv-border)" }}
    />
  );
}

/** Enter or Space on a strip icon or a component's name does what a click does. */
function activateOnKey(e: KeyboardEvent, act: () => void) {
  if (e.key !== "Enter" && e.key !== " ") return;
  e.preventDefault();
  e.stopPropagation();
  act();
}

/** #608 decision 1: where a strip label may break, with a hyphen, if it must. */
const STRIP_LABEL_BREAKS: Record<string, string> = {
  Mechanisms: "Mecha\u00ADnisms",
  Projections: "Projec\u00ADtions",
  Compositions: "Compo\u00ADsitions",
  Functions: "Func\u00ADtions",
  Conditions: "Condi\u00ADtions",
};

function CompactCategoryIcon({
  node,
  isActive,
}: {
  node: TaxonomyNode;
  isActive: boolean;
}) {
  // #696: while a component of this category is picked up, the tile shows
  // its icon, shaded and ringed, with a "+" ("+∞" while Keep placing is on);
  // clicking the tile then ends placing.
  const armedType = usePaletteStore((s) => s.armed?.type ?? null);
  const placeMode = usePlaceModeStore((s) => s.mode);
  const pickedHere = useMemo(
    () => (armedType && collectAllDefs([node]).some((d) => d.type === armedType) ? armedType : null),
    [armedType, node],
  );
  const pickedDef = pickedHere ? defOf(pickedHere) : undefined;
  const pickedIcon = pickedHere ? iconForType(pickedHere) : undefined;
  const icon = iconForCategory(node.id);
  // #608 decision 1: a readable label under the icon, when asked for.
  const labelled = usePaletteStore((s) => s.stripLabels);
  const toggle = (fromKeyboard = false) => {
    const store = usePaletteStore.getState();
    if (pickedHere) {
      store.setArmed(null);
      return;
    }
    if (store.compactFlyoutNodeId === node.id) store.closeCompactFlyout();
    else store.openCompactFlyout(node.id, fromKeyboard);
  };
  return (
    <div
      onClick={(e) => {
        e.stopPropagation();
        toggle(false);
      }}
      // Keyboard: Tab reaches it, Enter or Space opens or closes its menu.
      role="button"
      tabIndex={0}
      // #411: opened from the keyboard, the menu takes focus.
      onKeyDown={(e) => activateOnKey(e, () => toggle(true))}
      aria-label={pickedHere ? `${node.label}: placing ${displayName(pickedHere, "full")}; click to finish` : node.label}
      aria-expanded={isActive}
      data-picked={pickedHere ?? undefined}
      // #608 decision 1: says what the icon does (the panel's tooltip, decision 10).
      data-tip={pickedHere ? `Placing ${displayName(pickedHere, "full")}: click to finish` : categoryTooltip(node.label)}
      data-testid="palette-category"
      data-category={node.id}
      // #387: the open category is shaded as well as outlined (index.css).
      data-active={isActive || pickedHere ? "true" : undefined}
      className="pnv-palette-tile"
      style={{
        // Labelled, the tile takes the strip's width less a hair each side,
        // so "Compositions" fits on one line at 10 px.
        width: labelled ? STRIP_LABELLED_WIDTH - 4 : 32,
        height: labelled ? undefined : 32,
        minHeight: 32,
        padding: labelled ? "6px 0 4px" : undefined,
        boxSizing: "border-box",
        margin: "2px auto",
        borderRadius: 4,
        display: "flex",
        flexDirection: labelled ? "column" : undefined,
        gap: labelled ? 3 : undefined,
        alignItems: "center",
        justifyContent: "center",
        cursor: "pointer",
        fontSize: "var(--pnv-fs-14)",
        fontWeight: 700,
        color: "var(--pnv-text-body)",
        userSelect: "none",
        // For the corner mark.
        position: "relative",
      }}
    >
      {/* #608 decision 12: categories stay black; the corner chevron is what sets them apart. */}
      {pickedHere ? (
        pickedIcon ? (
          <ComponentIcon icon={pickedIcon} size={18} color={pickedDef?.color ?? "var(--pnv-text-body)"} />
        ) : (
          <span style={{ color: pickedDef?.color }}>{pickedDef?.icon}</span>
        )
      ) : icon ? (
        <ComponentIcon icon={icon} size={18} color="var(--pnv-text-body)" />
      ) : (
        node.label.charAt(0).toUpperCase()
      )}
      {pickedHere && (
        <span
          data-testid="palette-category-badge"
          aria-hidden="true"
          style={{
            position: "absolute",
            top: 1,
            right: 2,
            fontSize: "var(--pnv-fs-9)",
            fontWeight: 700,
            lineHeight: 1,
            color: "var(--pnv-primary)",
          }}
        >
          {placeMode === "keep" ? "+∞" : "+"}
        </span>
      )}
      {labelled && (
        <span
          data-testid="palette-category-label"
          lang="en"
          style={{
            fontSize: "var(--pnv-fs-10)",
            fontWeight: 400,
            lineHeight: 1.15,
            color: "var(--pnv-text-body)",
            textAlign: "center",
            maxWidth: "100%",
            // Wrapped where needed at a soft hyphen ("Compo-sitions"): the
            // full word at a readable size, never cut off.
            overflowWrap: "anywhere",
          }}
        >
          {STRIP_LABEL_BREAKS[node.label] ?? node.label}
        </span>
      )}
      {/* #608 decision 12: a category opens a menu to the right, so its tile
          carries a small corner chevron that a shortcut tile (a component)
          never has. */}
      <svg
        aria-hidden="true"
        data-testid="palette-category-mark"
        width="6"
        height="6"
        viewBox="0 0 6 6"
        // Labelled, beside the icon, clear of the label.
        style={labelled ? { position: "absolute", right: 3, top: 14 } : { position: "absolute", right: 2, bottom: 2 }}
      >
        <path d="M1 1 L5 3 L1 5" fill="none" stroke="var(--pnv-text-hint)" strokeWidth="1.2" />
      </svg>
    </div>
  );
}

function CompactFlyout({
  nodeId,
  tree,
  readOnly,
  favorites,
  onAdd,
  onDragStart,
}: {
  nodeId: string;
  /** The panel's tree, as shown (#619, #620). */
  tree: TaxonomyNode[];
  readOnly: boolean;
  favorites: string[];
  onAdd: (item: PnlObjectDef, viaKeyboard?: boolean) => void;
  onDragStart: (e: DragEvent, item: PnlObjectDef) => void;
}) {
  // #706: a strip menu is the folding tree rooted at its category.
  const node = findNode(nodeId, tree);
  const titleIcon = iconForCategory(nodeId);
  // #696: typing in the menu searches, as the open panel's search does.
  const flyoutQuery = usePaletteStore((s) => s.flyoutQuery);
  const allDefs = useMemo(() => collectAllDefs(tree), [tree]);
  const results = useMemo(() => {
    if (!flyoutQuery.trim()) return [];
    const askFavorites = searchesFavorites(flyoutQuery);
    return allDefs.filter((d) => matchesSearch(d.type, flyoutQuery) || (askFavorites && favorites.includes(d.type)));
  }, [flyoutQuery, allDefs, favorites]);
  const stripWidth = usePaletteStore((s) => s.stripLabels) ? STRIP_LABELLED_WIDTH : STRIP_WIDTH;
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current && ref.current.contains(t)) return;
      // Ignore clicks inside the sidebar column itself — those switch categories.
      const sidebar = ref.current?.parentElement;
      if (sidebar && sidebar.contains(t)) return;
      usePaletteStore.getState().closeCompactFlyout();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);
  // #411: opened from the keyboard (or a sub-menu entered with Enter), focus
  // goes to the menu's first row, so Tab and the arrows start there rather
  // than after the graph's controls. Opened with the mouse, focus stays put.
  const fromKeyboard = usePaletteStore((s) => s.compactFlyoutFromKeyboard);
  useEffect(() => {
    if (!fromKeyboard) return;
    ref.current?.querySelector<HTMLElement>("[data-flyout-item]")?.focus();
  }, [nodeId, fromKeyboard]);
  // The menu's category icon in the strip, where focus goes back to.
  const categoryIcon = () =>
    ref.current?.parentElement?.querySelector<HTMLElement>('[data-testid="palette-category"][aria-expanded="true"]') ?? null;
  // Escape closes the flyout through the shared stack (#1289); from inside
  // it, focus goes back to its icon in the strip (#411).
  useDismiss(true, () => {
    const back = ref.current?.contains(document.activeElement) ? categoryIcon() : null;
    usePaletteStore.getState().closeCompactFlyout();
    back?.focus();
  });
  // #411: the arrows move between the menu's rows; Home and End go to the ends.
  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    // #706: Left on a component goes up to the group it folds into.
    if (e.key === "ArrowLeft") {
      const group = (document.activeElement as HTMLElement | null)?.closest("[data-tree-group]");
      const row = group?.querySelector<HTMLElement>(":scope > button");
      if (row) {
        e.preventDefault();
        row.focus();
      }
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[data-flyout-item]"));
    if (items.length === 0) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next =
      e.key === "Home" ? 0
      : e.key === "End" ? items.length - 1
      : e.key === "ArrowDown" ? (at + 1) % items.length
      : (at <= 0 ? items.length : at) - 1;
    items[next].focus();
  };

  if (!node) return null;

  return (
    <div
      ref={ref}
      data-testid="palette-compact-flyout"
      style={{
        position: "absolute",
        left: stripWidth,
        top: 0,
        bottom: 0,
        width: 240,
        background: "var(--pnv-surface)",
        borderRight: "1px solid var(--pnv-border-faint)",
        boxShadow: "var(--pnv-shadow-flyout)",
        display: "flex",
        flexDirection: "column",
        // #623: above the strip's edge tab (35, .pnv-handle in index.css),
        // which hangs off the strip's right edge into the menu's left edge.
        zIndex: 36,
      }}
    >
      {/* #706: the category's name heads its menu; the tree below folds in
          place, so there is no breadcrumb. */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 4,
          padding: "8px 10px",
          borderBottom: "1px solid var(--pnv-border-faint)",
          fontSize: "var(--pnv-fs-11)",
          color: "var(--pnv-text-body)",
          flexShrink: 0,
        }}
      >
        <span
          data-testid="palette-flyout-title"
          style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}
        >
          {titleIcon && <ComponentIcon icon={titleIcon} size={14} color="var(--pnv-text-body)" />}
          {node.label}
        </span>
        {/* #627: a spoken name, and a 24 px hit area (pnv-hit-24) around the
            same small ✕. */}
        <button
          onClick={() => usePaletteStore.getState().closeCompactFlyout()}
          data-tip="Close menu"
          aria-label="Close menu"
          data-testid="palette-flyout-close"
          className="pnv-hit-24"
          style={{
            border: "none",
            background: "none",
            cursor: "pointer",
            fontSize: "var(--pnv-fs-13)",
            color: "var(--pnv-text-hint)",
            padding: "0 2px",
            lineHeight: 1,
          }}
        >
          {"✕"}
        </button>
      </div>

      {flyoutQuery && (
        <div style={{ padding: "6px 10px 2px", flexShrink: 0 }}>
          <input
            type="text"
            autoFocus
            aria-label="Search components"
            data-testid="palette-flyout-search"
            value={flyoutQuery}
            onChange={(e) => usePaletteStore.getState().setFlyoutQuery(e.target.value)}
            style={{
              width: "100%",
              fontSize: "var(--pnv-fs-12)",
              padding: "5px 8px",
              border: "1px solid var(--pnv-border)",
              borderRadius: 4,
              outline: "none",
              background: "var(--pnv-surface)",
              boxSizing: "border-box",
            }}
          />
        </div>
      )}
      {readOnly && <ReadOnlyNote />}
      {/* Body */}
      <div
        role="group"
        aria-label={node.label}
        data-testid="palette-flyout-body"
        onKeyDown={onMenuKey}
        style={{ flex: 1, overflowY: "auto", padding: "4px 0" }}
      >
        {/* #706: a folding tree; Recent above it only when asked for. */}
        {flyoutQuery ? (
          // #696: typed into, the menu searches every component.
          <div data-testid="palette-flyout-results">
            <MenuHeading id="pnv-menu-heading-results" label={`Results (${results.length})`} depth={0} />
            {results.length === 0 && (
              <div style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-faint)", padding: "8px 12px" }}>
                No matching components
              </div>
            )}
            {results.map((item) => (
              <PaletteLeaf
                key={item.type}
                item={item}
                compact={false}
                depth={0}
                groupText={groupPathText(item.type)}
                isFavorite={favorites.includes(item.type)}
                onAdd={onAdd}
                onDragStart={onDragStart}
                onToggleFavorite={() => usePaletteStore.getState().toggleFavorite(item.type)}
              />
            ))}
          </div>
        ) : (
        <>
          <RecentSection category={node} favorites={favorites} onAdd={onAdd} onDragStart={onDragStart} />
          {/* #706: the open panel's own tree, rooted at this category. */}
          <TreeLevelView node={node} depth={0} favorites={favorites} onAdd={onAdd} onDragStart={onDragStart} />
        </>
        )}
      </div>
    </div>
  );
}
