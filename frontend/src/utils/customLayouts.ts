/**
 * The graph toolbar's layout switch and its two menus (#607): what each does.
 *
 *   Automatic   the open model's automatic style arranges the nodes.
 *   Custom      the user's own positions, kept automatically as nodes move.
 *               A model can have several custom layouts, each with a name.
 *
 * Every change here is a History step, so Undo and Redo take it back:
 * switching between Automatic and Custom, showing another custom layout,
 * making, renaming or deleting one, and the four actions that move nodes
 * (Rearrange from the automatic style, the two flips, Tidy inputs and
 * outputs). Each step remembers which layout was on screen
 * (`Snapshot.layout`), so Undo brings that layout back before its positions:
 * it never changes a layout that isn't showing, and switching away and back
 * keeps a layout's history.
 *
 * The words ("Default" never appears; "(default)" is only ever a tag after a
 * real name) are worked out here too, so they can be tested.
 */

import type { Node } from "@xyflow/react";
import { useModelStore, autoSizeGroups, fitFramesAndMakeRoom, modelHasNesting, usesFlatPositions } from "@/stores/modelStore";
import { useGraphSettings, type GraphDirection, type LayoutStyle } from "@/stores/graphSettingsStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { useLibraryLayoutStore, type LibraryLayoutInfo } from "@/stores/libraryLayoutStore";
import { canvasTidyHandle } from "@/stores/ioRowsStore";
import { usePortLayout } from "@/stores/portLayoutStore";
import { libraryTokenNow, onLibraryLayout } from "@/utils/libraryLayoutNow";

export { onLibraryLayout };
import { applyLayout } from "@/utils/layout";
import { recordAction } from "@/utils/history";
import { fitViewToNewLayout, rebuildGraph } from "@/utils/graphView";
import { afterDrag, layoutMoveCount, movedSince, noteLayoutMove } from "@/utils/layoutMoves";
import { ioRowViolations, tidyIoRows } from "@/utils/ioRows";
import { ensureShowGraphPlacement } from "@/hooks/useShowGraphLayout";
import { useShowGraphCurves } from "@/stores/showGraphCurvesStore";
import { layoutStyleLabel } from "@/stores/graphLayoutDefaultStore";
import { setModelDirection, setModelStyle, setModelUserStyle } from "@/utils/modelLayoutChoice";
import { findUserStyle, useUserLayoutStylesStore, type UserLayoutStyle } from "@/stores/userLayoutStylesStore";
import {
  deleteVariant,
  layoutFileText,
  newCustomLayout,
  setActiveVariant,
  setLayoutLabel,
  type SidecarVariant,
  type SidecarView,
} from "@/utils/sidecarApi";

// ── Words ────────────────────────────────────────────────────────────────

/** The name the file "Default" goes by when it has none of its own (#607: "Default" never shows). */
export const FIRST_LAYOUT_NAME = "Original";
/**
 * The layout PsyNeuView ships for a model (#913), listed under Custom ▾; a
 * Library model opens in Automatic (#985). Only the shipped layout is ever
 * called this, never one of the user's (#991).
 */
export const LIBRARY_LAYOUT_NAME = "Library layout";
/** What a layout of the user's own is called, for a model with a Library layout, until they name it (#991). */
export const MY_LAYOUT_NAME = "My layout";
/** The name a custom layout made from show_graph's arrangement starts with (#913). */
export const SHOW_GRAPH_LAYOUT_NAME = "show_graph";

/** A custom layout's name in the interface; `first` is what "Default" goes by. */
export function layoutName(v: Pick<SidecarVariant, "name" | "label">, first: string = FIRST_LAYOUT_NAME): string {
  return v.label || (v.name === "Default" ? first : v.name);
}

/** The model's custom layouts whose files are there. */
export function customLayouts(sidecars: SidecarView | null | undefined): SidecarVariant[] {
  return (sidecars?.layouts ?? []).filter((v) => !v.missing);
}

/**
 * The words on the switch's Custom half: just "Custom" with one layout (or
 * none yet); with two or more, the one in use is named ("Custom: Talk
 * version").
 */
export function customButtonText(sidecars: SidecarView | null | undefined, first: string = FIRST_LAYOUT_NAME): string {
  const layouts = customLayouts(sidecars);
  if (layouts.length < 2) return "Custom";
  const active = layouts.find((v) => v.active) ?? layouts[0];
  return `Custom: ${layoutName(active, first)}`;
}

/** One line of Custom ▾'s list of layouts (#991). */
export interface LayoutRow {
  /** "library" for the Library layout, else the layout's index name. */
  key: string;
  label: string;
  /** The Library layout, as PsyNeuView ships it: read only, never renamed or deleted. */
  library: boolean;
  /** Its file; null for a Library layout none of the model's files holds yet. */
  entry: SidecarVariant | null;
  active: boolean;
}

/** A layout of the user's own's name, for a model with a Library layout: never "Library layout" (#991). */
export function ownLayoutName(v: Pick<SidecarVariant, "name" | "label">): string {
  if (v.label && v.label !== LIBRARY_LAYOUT_NAME) return v.label;
  return v.name === "Default" ? MY_LAYOUT_NAME : v.name;
}

/**
 * The layouts Custom ▾ lists (#991). For a model PsyNeuView ships a layout
 * for, the Library layout comes first, always: the model's file that holds
 * it as shipped (`library.libraryToken`), or none yet. Every other file is a
 * layout of the user's own, "My layout" until named.
 */
export function layoutRows(
  sidecars: SidecarView | null | undefined,
  library: Pick<LibraryLayoutInfo, "shipped" | "libraryToken"> | null | undefined,
): LayoutRow[] {
  const layouts = customLayouts(sidecars);
  if (!library?.shipped) return layouts.map((v) => ({ key: v.name, label: layoutName(v), library: false, entry: v, active: v.active }));
  const lib = library.libraryToken ? layouts.find((v) => tokenOf(v) === library.libraryToken) ?? null : null;
  return [
    { key: "library", label: LIBRARY_LAYOUT_NAME, library: true, entry: lib, active: !!lib?.active },
    ...layouts
      .filter((v) => v !== lib)
      .map((v) => ({ key: v.name, label: ownLayoutName(v), library: false, entry: v, active: v.active })),
  ];
}

/** The switch's Custom half from Custom ▾'s list: "Custom", or with two or more, the one in use named. */
export function rowsButtonText(rows: LayoutRow[]): string {
  if (rows.length < 2) return "Custom";
  return `Custom: ${(rows.find((r) => r.active) ?? rows[0]).label}`;
}

/**
 * Whether making a new layout asks to name the one in use too (#607), for a
 * model with a Library layout (#991): only when that is the user's one
 * layout of their own, unnamed. The Library layout is never renamed.
 */
export function needsFirstNameFor(
  sidecars: SidecarView | null | undefined,
  library: Pick<LibraryLayoutInfo, "shipped" | "libraryToken"> | null | undefined,
): boolean {
  if (!library?.shipped) return needsFirstName(sidecars);
  const rows = layoutRows(sidecars, library);
  const active = rows.find((r) => r.active);
  const own = rows.filter((r) => !r.library);
  return !!active && !active.library && own.length === 1 && (!active.entry?.label || active.entry.label === LIBRARY_LAYOUT_NAME);
}

/** Whether the model has a custom layout yet with a name of its own (only asked for once there are two). */
export function needsFirstName(sidecars: SidecarView | null | undefined): boolean {
  const layouts = customLayouts(sidecars);
  // None listed yet: the model's first custom layout hasn't been listed
  // (a fresh model whose positions were only just kept). It is the one in
  // use, and it gets named too.
  return layouts.length === 0 || (layouts.length === 1 && !layouts[0].label);
}

/** Why a name can't be used for a custom layout, or null. */
export function layoutNameProblem(name: string, taken: string[], other?: string): string | null {
  const text = name.trim();
  if (!text) return "Give it a name";
  if (text.length > 60) return "At most 60 characters";
  if (taken.some((t) => t.toLowerCase() === text.toLowerCase())) return `There is already a layout called "${text}"`;
  if (other !== undefined && other.trim().toLowerCase() === text.toLowerCase()) return "The two layouts need different names";
  return null;
}

// ── What is on screen ──────────────────────────────────────────────────────

/** The nodes as the canvas has them: the store's don't follow a drag. */
function nodesOnScreen(): Node[] {
  return (canvasTidyHandle()?.nodes() ?? useModelStore.getState().nodes).map((n) => ({ ...n }));
}

function positionsOf(nodes: Node[]): Record<string, { x: number; y: number }> {
  const out: Record<string, { x: number; y: number }> = {};
  for (const n of nodes) {
    if (n.id.startsWith("cluster::")) continue; // #697/#713: frames are never saved
    const vn = (n.data as { varName?: string } | undefined)?.varName || n.id;
    out[vn] = { x: n.position.x, y: n.position.y };
  }
  return out;
}

/**
 * Save the positions to the custom layout on screen (the server writes the
 * active one), and say they moved, so a reply still out can't put them back
 * (#607 B9). False when the save failed.
 */
async function savePositions(nodes: Node[]): Promise<boolean> {
  const { filePath, lastLayoutPositions } = useModelStore.getState();
  if (!filePath) return false;
  noteLayoutMove(nodes);
  // #659: over the last loaded layout, so the other view's nodes stay.
  const merged = { ...lastLayoutPositions, ...positionsOf(nodes) };
  // #719: the flattened and PyTorch views have their own namespace.
  const body = usesFlatPositions() ? { file_path: filePath, flatPositions: merged } : { file_path: filePath, positions: merged };
  try {
    const r = await fetch("/api/model/save-layout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(r.statusText);
    return true;
  } catch (e) {
    // #607 B5: say so, rather than leave the screen and the file disagreeing.
    useNotificationStore.getState().addNotification(
      "error",
      `The custom layout couldn't be saved: ${e instanceof Error ? e.message : String(e)}`,
    );
    return false;
  }
}

function notify(message: string) {
  useNotificationStore.getState().addNotification("info", message, { key: "custom-layout" });
}

function failed(what: string, e: unknown) {
  useNotificationStore
    .getState()
    .addNotification("error", `${what}: ${e instanceof Error ? e.message : String(e)}`, { key: "custom-layout" });
}

// ── Switching ────────────────────────────────────────────────────────────

/**
 * Show Automatic (true) or Custom (false). The graph is built again in that
 * mode, the view fitted to it (#895), and the switch is a History step.
 */
export async function switchLayoutMode(auto: boolean): Promise<void> {
  const store = useModelStore.getState();
  if (!store.filePath || store.autoLayout === auto) return;
  store.setAutoLayout(auto);
  let why: string | null = null;
  await fitViewToNewLayout(async () => {
    why = await rebuildGraph(auto ? "Switched to Automatic" : "Switched to Custom", { yieldToMoves: true });
    return why;
  });
  // #607 B5: a switch that couldn't rebuild the graph says so, and goes back.
  if (why) {
    useModelStore.getState().setAutoLayout(!auto);
    useNotificationStore
      .getState()
      .addNotification("error", `Couldn't switch to ${auto ? "Automatic" : "Custom"}: ${why}`, { key: "custom-layout" });
  }
}

/** Show the custom layout called `name` (by its index name), switching to Custom. */
export async function showCustomLayout(name: string): Promise<void> {
  const store = useModelStore.getState();
  const filePath = store.filePath;
  if (!filePath) return;
  const layouts = customLayouts(store.sidecars);
  const target = layouts.find((v) => v.name === name);
  if (!target) return;
  if (target.active && !store.autoLayout) return;
  try {
    if (!target.active) {
      await setActiveVariant(filePath, "layout", name);
      await useModelStore.getState().refreshSidecars();
    }
  } catch (e) {
    failed("Couldn't show that layout", e);
    return;
  }
  useModelStore.getState().setAutoLayout(false);
  await fitViewToNewLayout(() => rebuildGraph(`Showed custom layout ${layoutName(target)}`, { yieldToMoves: true }));
}

/**
 * Pick the open model's automatic style (#607): this model only; the default
 * stays in Settings. The model switches to Automatic, to show it.
 */
export async function chooseAutomaticStyle(style: LayoutStyle): Promise<void> {
  const store = useModelStore.getState();
  if (!store.filePath) return;
  const g = useGraphSettings.getState();
  if (g.layoutStyle === style && store.autoLayout) return;
  setModelStyle(store.filePath, style);
  if (!store.autoLayout) {
    await switchLayoutMode(true);
    return;
  }
  await fitViewToNewLayout(() => rebuildGraph(`Automatic style: ${layoutStyleLabel(style)}`, { yieldToMoves: true }));
}

/**
 * Pick a style of your own for the open model (#914): this model only. The
 * model switches to Automatic, to show it.
 */
export async function chooseUserStyle(id: string): Promise<void> {
  const store = useModelStore.getState();
  if (!store.filePath) return;
  const recipe = findUserStyle(id, store.filePath);
  if (!recipe) return;
  const sameStyle = useUserLayoutStylesStore.getState().active?.id === id;
  setModelUserStyle(store.filePath, id);
  if (!store.autoLayout) {
    await switchLayoutMode(true);
    return;
  }
  if (sameStyle && JSON.stringify(useUserLayoutStylesStore.getState().active) === JSON.stringify(recipe)) return;
  await fitViewToNewLayout(() => rebuildGraph(`Automatic style: ${recipe.name}`, { yieldToMoves: true }));
}

/**
 * Keep the style `style` with the open model (#914 Save with this model), or
 * stop keeping one (null), so people it is shared with see the same
 * arrangement. False when it couldn't be saved.
 */
export async function saveStyleWithModel(style: UserLayoutStyle | null): Promise<boolean> {
  const { filePath } = useModelStore.getState();
  if (!filePath) return false;
  try {
    const r = await fetch("/api/model/automatic-style", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file_path: filePath, style }),
    });
    if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { detail?: string }).detail ?? r.statusText);
  } catch (e) {
    failed("Couldn't save the style with the model", e);
    return false;
  }
  useUserLayoutStylesStore.getState().setModelStyle(filePath, style);
  return true;
}

/** Pick the Layered direction for the open model; Automatic shows it. */
export async function chooseDirection(direction: GraphDirection): Promise<void> {
  const store = useModelStore.getState();
  if (!store.filePath) return;
  setModelDirection(store.filePath, direction);
  if (!store.autoLayout) {
    await switchLayoutMode(true);
    return;
  }
  await fitViewToNewLayout(() => rebuildGraph("Changed the direction", { yieldToMoves: true }));
}

// ── Making, naming and deleting custom layouts ─────────────────────────────

/** The layout files a change touches, by token, as they are now. */
async function filesNow(filePath: string, tokens: string[]): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  for (const t of tokens) out[t] = await layoutFileText(filePath, t).catch(() => null);
  return out;
}

/** Record a change to layout files as one History step. */
async function recordFiles(description: string, filePath: string, before: Record<string, string | null>) {
  const after = await filesNow(filePath, Object.keys(before));
  recordAction(description, { layoutFiles: { filePath, before, after } });
}

function tokenOf(v: SidecarVariant | undefined): string | null {
  return v?.token ?? (v?.name === "Default" ? "Default" : v?.name ?? null);
}

/**
 * Make a new custom layout called `name` from the positions on screen, and
 * show it. `firstName` names the layout in use first, when it has none (the
 * owner's rule: when a second layout is made, the user names both).
 */
export async function makeCustomLayout(
  name: string,
  firstName?: string | null,
  positions: Record<string, { x: number; y: number }> = positionsOf(nodesOnScreen()),
): Promise<boolean> {
  const store = useModelStore.getState();
  const filePath = store.filePath;
  if (!filePath) return false;
  // The one in use, even if its file isn't listed yet: the backend writes it
  // to name it, and Undo takes that back too.
  const current = (store.sidecars?.layouts ?? []).find((v) => v.active);
  // None listed yet: the backend writes the default file, named.
  const currentToken = current ? tokenOf(current) : firstName ? "Default" : null;
  const before = await filesNow(filePath, currentToken ? [currentToken] : []);
  let view: SidecarView;
  try {
    view = await newCustomLayout(
      filePath,
      name,
      usesFlatPositions() ? {} : positions,
      { currentLabel: firstName ?? null, flatPositions: usesFlatPositions() ? positions : undefined },
    );
  } catch (e) {
    failed("Couldn't make the layout", e);
    return false;
  }
  useModelStore.getState().setSidecars(view);
  const made = customLayouts(view).find((v) => v.active);
  const madeToken = tokenOf(made);
  if (madeToken) before[madeToken] = null;
  useModelStore.getState().setAutoLayout(false);
  await recordFiles(`Made custom layout ${name}`, filePath, before);
  return true;
}

// ── The Library layout stays as it shipped (#913) ──────────────────────────

/** The first "Custom N" no layout is called yet. */
export function nextCustomName(taken: string[]): string {
  const used = new Set(taken.map((t) => t.trim().toLowerCase()));
  for (let i = 1; ; i++) if (!used.has(`custom ${i}`)) return `Custom ${i}`;
}

/** The first "My layout", "My layout 2", … no layout is called yet (#991). */
export function nextMyLayoutName(taken: string[]): string {
  const used = new Set(taken.map((t) => t.trim().toLowerCase()));
  if (!used.has(MY_LAYOUT_NAME.toLowerCase())) return MY_LAYOUT_NAME;
  for (let i = 2; ; i++) if (!used.has(`${MY_LAYOUT_NAME} ${i}`.toLowerCase())) return `${MY_LAYOUT_NAME} ${i}`;
}

/**
 * Custom ▾ ▸ Library layout (#991): show the layout PsyNeuView ships for the
 * model, as shipped, in Custom. When none of the model's layout files holds
 * it (its first file is the user's own), the backend writes it to a file of
 * its own; the user's layouts are never changed.
 */
export async function showLibraryLayout(): Promise<void> {
  const store = useModelStore.getState();
  const filePath = store.filePath;
  if (!filePath) return;
  if (onLibraryLayout()) return;
  try {
    const r = await fetch("/api/model/library-layout/show", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file_path: filePath }),
    });
    if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { detail?: string }).detail ?? r.statusText);
    await useModelStore.getState().refreshSidecars();
    await useLibraryLayoutStore.getState().refresh(filePath);
  } catch (e) {
    failed("Couldn't show the Library layout", e);
    return;
  }
  useModelStore.getState().setAutoLayout(false);
  await fitViewToNewLayout(() => rebuildGraph(`Showed the ${LIBRARY_LAYOUT_NAME}`, { yieldToMoves: true }));
}

type Positions = Record<string, { x: number; y: number }>;
let leaving: Promise<boolean> | null = null;

/**
 * A move on the Library layout (owner, 2026-12-19: "if we change the layout
 * of a library model, that becomes a custom layout"). The positions, with the
 * move, become a new custom layout of the user's own, "My layout" (#991),
 * shown at once; the Library layout keeps its positions and stays in Custom ▾. One
 * History step, `description`, with the move: Undo takes the new layout away
 * and shows the Library layout again.
 *
 * False when no layout was made: it failed (and said so), or a move before
 * was already making one, which the caller's move then goes to.
 */
export async function leaveLibraryLayout(
  description: string,
  nodes: Node[],
  what: string = "Your move is",
  step: { reshapes?: boolean } = {},
): Promise<boolean> {
  if (leaving) {
    await leaving;
    return false;
  }
  leaving = (async () => {
    const store = useModelStore.getState();
    const filePath = store.filePath;
    if (!filePath) return false;
    // The Library layout's file, for the view not on screen (nested or flat).
    let kept: {
      positions?: Positions;
      flatPositions?: Positions;
      portPositions?: Record<string, unknown>;
      edgeRoutes?: Record<string, unknown>;
      flatEdgeRoutes?: Record<string, unknown>;
    } = {};
    try {
      const text = await layoutFileText(filePath, libraryTokenNow() ?? "Default");
      if (text) kept = JSON.parse(text);
    } catch {
      // Only the view on screen is copied.
    }
    const flat = usesFlatPositions();
    const onScreen = { ...(flat ? kept.flatPositions : kept.positions), ...store.lastLayoutPositions, ...positionsOf(nodes) };
    const library = useLibraryLayoutStore.getState().info;
    const name = nextMyLayoutName(layoutRows(store.sidecars, library).map((r) => r.label));
    let view: SidecarView;
    try {
      view = await newCustomLayout(filePath, name, flat ? kept.positions ?? {} : onScreen, {
        flatPositions: flat ? onScreen : kept.flatPositions,
      });
    } catch (e) {
      failed("Couldn't keep the move as a custom layout of your own", e);
      return false;
    }
    // #993: the copy keeps the Library layout's ports and the other view's
    // lines too (the view on screen's lines are saved with the change).
    const carried = {
      ...(kept.portPositions ? { portPositions: kept.portPositions } : {}),
      ...(flat ? (kept.edgeRoutes ? { edgeRoutes: kept.edgeRoutes } : {}) : kept.flatEdgeRoutes ? { flatEdgeRoutes: kept.flatEdgeRoutes } : {}),
    };
    if (Object.keys(carried).length) {
      await fetch("/api/model/save-layout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file_path: filePath, ...carried }),
      }).catch(() => {});
    }
    noteLayoutMove(nodes);
    useModelStore.getState().setSidecars(view);
    const madeToken = tokenOf(customLayouts(view).find((v) => v.active));
    const before: Record<string, string | null> = madeToken ? { [madeToken]: null } : {};
    const after = await filesNow(filePath, Object.keys(before));
    // The move's step, as a drag records it (the canvas's nodes), with the new file.
    recordAction(description, { moves: true, ...(step.reshapes ? { reshapes: true } : {}), nodes, layoutFiles: { filePath, before, after } });
    notify(`${what} kept in a layout of your own, "${name}". The ${LIBRARY_LAYOUT_NAME} is unchanged, in Custom ▾.`);
    return true;
  })();
  try {
    return await leaving;
  } finally {
    leaving = null;
  }
}

/**
 * #993: a change to what's drawn (a line reshaped, a port moved) made on the
 * Library layout goes to a new layout of the user's own first, as a node
 * move does (#991): one History step, `description`, which Undo takes back to
 * the Library layout. Resolves `save`: whether the caller may now write the
 * change (never into the Library layout, as when making the copy failed);
 * and `recorded`: whether the step is already in History.
 */
export async function keepOffLibraryLayout(
  description: string,
  nodes: Node[],
  what: string,
  step: { reshapes?: boolean } = {},
): Promise<{ save: boolean; recorded: boolean }> {
  if (!onLibraryLayout()) return { save: true, recorded: false };
  const recorded = await leaveLibraryLayout(description, nodes, what, step);
  return { save: !onLibraryLayout(), recorded };
}

/**
 * Save the ports moved by hand (#282, #947) to the layout on screen, keyed
 * by node name, as node positions are. On the Library layout (#993) the move
 * makes a layout of the user's own first, which the ports are saved to.
 */
export async function savePortOverrides(nodeId: string): Promise<void> {
  const { filePath, nodes } = useModelStore.getState();
  if (!filePath) return;
  const node = nodes.find((n) => n.id === nodeId);
  const label = String((node?.data as { label?: string } | undefined)?.label || nodeId);
  const { save } = await keepOffLibraryLayout(`Moved a port of ${label}`, nodes, "Moving the port is");
  if (!save) return;
  const idToVar: Record<string, string> = {};
  for (const n of useModelStore.getState().nodes) idToVar[n.id] = (n.data as { varName?: string } | undefined)?.varName || n.id;
  const portPositions: Record<string, Record<string, number>> = {};
  for (const [nid, ports] of Object.entries(usePortLayout.getState().overrides)) portPositions[idToVar[nid] || nid] = ports;
  await fetch("/api/model/save-layout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ file_path: filePath, portPositions }),
  }).catch(() => {});
}

/** Give the custom layout `name` (index name) the name `label`. */
export async function renameCustomLayout(name: string, label: string): Promise<boolean> {
  const store = useModelStore.getState();
  const filePath = store.filePath;
  if (!filePath) return false;
  const target = customLayouts(store.sidecars).find((v) => v.name === name);
  const token = tokenOf(target);
  if (!target || !token) return false;
  const before = await filesNow(filePath, [token]);
  try {
    useModelStore.getState().setSidecars(await setLayoutLabel(filePath, name, label));
  } catch (e) {
    failed("Couldn't rename the layout", e);
    return false;
  }
  await recordFiles(`Renamed layout ${layoutName(target)} to ${label}`, filePath, before);
  return true;
}

/**
 * Delete the custom layout `name`, after asking. The first layout (the
 * model's own layout file, which also keeps whether the model is locked) is
 * never deleted. Deleting the one in use shows the first layout (#606 B12:
 * the canvas used to stay on the deleted positions).
 */
export async function deleteCustomLayout(name: string): Promise<boolean> {
  const store = useModelStore.getState();
  const filePath = store.filePath;
  if (!filePath) return false;
  const target = customLayouts(store.sidecars).find((v) => v.name === name);
  const token = tokenOf(target);
  if (!target || !token || token === "Default") return false;
  if (!window.confirm(`Delete the custom layout "${layoutName(target)}"? Undo brings it back.`)) return false;
  const wasActive = target.active;
  const before = await filesNow(filePath, [token]);
  try {
    await deleteVariant(filePath, "layout", name);
    await useModelStore.getState().refreshSidecars();
  } catch (e) {
    failed("Couldn't delete the layout", e);
    return false;
  }
  if (wasActive && !useModelStore.getState().autoLayout) {
    // The positions on screen were the deleted layout's: show the one now in use.
    await fitViewToNewLayout(() => rebuildGraph(undefined, { yieldToMoves: true }));
  }
  await recordFiles(`Deleted custom layout ${layoutName(target)}`, filePath, before);
  return true;
}

/**
 * Custom ▾ ▸ New custom layout from show_graph (#913): ask PsyNeuLink's
 * show_graph for its arrangement of the graph on screen, and keep it as a new
 * custom layout called `name`, shown at once. Since #913 show_graph's
 * arrangement is a saved layout rather than an automatic style.
 */
export async function makeShowGraphLayout(name: string, firstName?: string | null): Promise<boolean> {
  const store = useModelStore.getState();
  if (!store.filePath || nodesOnScreen().length === 0) return false;
  if (!(await ensureShowGraphPlacement())) {
    notify("show_graph's arrangement couldn't be had, so no layout was made");
    return false;
  }
  const { edges } = useModelStore.getState();
  const copies = nodesOnScreen().map((n) => ({ ...n, position: { ...n.position } }));
  const laid = applyLayout("showgraph", copies, edges, { direction: "BT" });
  // Its line courses belong to the automatic show_graph style only.
  if (useGraphSettings.getState().layoutStyle !== "showgraph") useShowGraphCurves.getState().clear();
  if (!(await makeCustomLayout(name, firstName, positionsOf(laid)))) return false;
  await fitViewToNewLayout(() => rebuildGraph(undefined, { yieldToMoves: true }));
  return true;
}

/**
 * Custom ▾ ▸ Save as this model's Library layout… (#913, Developer mode):
 * write the arrangement on screen into the layout PsyNeuView ships for the
 * model (`file`, in the checkout it runs from), after asking. A developer
 * commits it in a pull request. Never writes into PsyNeuLink's files.
 *
 * Each view has its own Library layout (#976): in the nested view it is the
 * file's `positions`, in the inline view (nested compositions drawn open)
 * its `flatPositions` (#719). Saving one leaves the other as it is. Not in
 * the PyTorch view, whose groups aren't the model's compositions.
 */
export async function saveLibraryLayout(file: string): Promise<boolean> {
  const { filePath } = useModelStore.getState();
  if (!filePath) return false;
  if (useGraphSettings.getState().pytorch) {
    notify("Leave the PyTorch view to save the Library layout: it keeps the nested and inline views' positions");
    return false;
  }
  const inline = usesFlatPositions();
  // A model that nests no composition has one view, and its words name none.
  const view = modelHasNesting() ? (inline ? "inline view" : "nested view") : null;
  const other = inline ? "nested view" : "inline view";
  if (
    !window.confirm(
      `Save the arrangement on screen as this model's Library layout${view ? ` for the ${view}` : ""}? This writes ${file} in the ` +
        "PsyNeuView checkout you are running, which you then commit. " +
        (view ? `The ${other}'s layout stays as it is. ` : "") +
        "The layout it replaces is kept, so people who have it are offered the new one.",
    )
  )
    return false;
  const positions = positionsOf(nodesOnScreen());
  try {
    const r = await fetch("/api/model/save-library-layout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(inline ? { file_path: filePath, flatPositions: positions } : { file_path: filePath, positions }),
    });
    if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { detail?: string }).detail ?? r.statusText);
  } catch (e) {
    failed("Couldn't save the Library layout", e);
    return false;
  }
  notify(`Saved ${view ? `the ${view}'s` : "the"} Library layout to ${file}. Commit it to ship it.`);
  return true;
}

// ── Actions that move nodes ────────────────────────────────────────────────

/** The four actions in Custom ▾ that move every node; each asks first. */
export type CustomAction = "rearrange" | "flipY" | "flipX" | "tidy";

/** What each action asks before it runs. */
export function confirmText(action: CustomAction, style: LayoutStyle, layout: string | null): string {
  const which = layout ? `the custom layout "${layout}"` : "your custom layout";
  switch (action) {
    case "rearrange":
      return `Rearrange ${which} in the automatic style (${layoutStyleLabel(style)})? Every node moves. Undo puts them back.`;
    case "flipY":
      return `Flip ${which} up–down? Undo puts it back.`;
    case "flipX":
      return `Flip ${which} left–right? Undo puts it back.`;
    case "tidy":
      return `Move each composition's inputs onto its bottom row and its outputs onto its top row, in ${which}? Undo puts them back.`;
  }
}

/** Why Tidy has nothing to do now, or null. */
export function tidyRefusal(): string | null {
  const canvas = canvasTidyHandle();
  if (!canvas) return "Show the graph to tidy its inputs and outputs";
  if (ioRowViolations(canvas.nodes()).length === 0)
    return "Every composition already has its inputs on the bottom row and its outputs on the top";
  return null;
}

function sizeOf(n: Node): { w: number; h: number } {
  const style = (n.style ?? {}) as { width?: unknown; height?: unknown };
  const num = (v: unknown) => (typeof v === "number" ? v : 0);
  return {
    w: n.measured?.width ?? n.width ?? num(style.width),
    h: n.measured?.height ?? n.height ?? num(style.height),
  };
}

/**
 * Mirror the graph (#607 B4): top-level nodes about the middle of the graph,
 * nodes inside a composition frame within their frame. Positions inside a
 * frame are relative to it, and mixing the two scrambled the nested view.
 * Each node keeps its size, so it is its box that is mirrored.
 */
export function flipNodes(nodes: Node[], axis: "x" | "y"): Node[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const top = nodes.filter((n) => !n.parentId);
  const lo = (n: Node) => (axis === "y" ? n.position.y : n.position.x);
  const span = (n: Node) => (axis === "y" ? sizeOf(n).h : sizeOf(n).w);
  if (top.length === 0) return nodes;
  const min = Math.min(...top.map(lo));
  const max = Math.max(...top.map((n) => lo(n) + span(n)));
  return nodes.map((n) => {
    const parent = n.parentId ? byId.get(n.parentId) : undefined;
    const extent = parent ? span(parent) : null;
    const at = parent && extent ? extent - lo(n) - span(n) : min + max - lo(n) - span(n);
    return { ...n, position: axis === "y" ? { x: n.position.x, y: at } : { x: at, y: n.position.y } };
  });
}

/**
 * Run one of Custom ▾'s actions on the custom layout, after asking. In
 * Automatic, the model switches to Custom first: these change the custom
 * layout, never the automatic arrangement (#607 B2: a flip used to save a
 * custom layout while the switch still said Automatic). Each is undoable:
 * the positions before and after are History steps (#607 B3).
 */
export async function runCustomAction(action: CustomAction): Promise<void> {
  const store = useModelStore.getState();
  if (!store.filePath) return;
  const rows = layoutRows(store.sidecars, useLibraryLayoutStore.getState().info);
  const active = rows.find((r) => r.active);
  const style = useGraphSettings.getState().layoutStyle;
  if (!window.confirm(confirmText(action, style, rows.length > 1 && active ? active.label : null))) return;

  if (useModelStore.getState().autoLayout) await switchLayoutMode(false);
  // #991: the Library layout is never changed. The action changes a copy,
  // a layout of the user's own, made first.
  if (onLibraryLayout()) {
    const what = action === "rearrange" ? "Rearranging" : action === "tidy" ? "Tidying" : "The flip";
    const made = await leaveLibraryLayout(`Kept the ${LIBRARY_LAYOUT_NAME} as a layout of your own`, nodesOnScreen(), `${what} is`);
    if (!made) return;
  }
  if (action === "tidy") {
    const why = tidyRefusal();
    if (why) {
      notify(why);
      return;
    }
    canvasTidyHandle()?.tidy();
    return;
  }

  if (nodesOnScreen().length === 0) return;
  let before: Node[];
  let after: Node[];
  let description: string;
  if (action === "rearrange") {
    // #607 B8: Standard waits for show_graph's own answer rather than
    // saving the Layered stand-in drawn until it comes.
    const movesBefore = layoutMoveCount();
    if (style === "showgraph" && !(await ensureShowGraphPlacement())) {
      notify("show_graph's arrangement couldn't be had, so nothing was rearranged");
      return;
    }
    // The answer can take a second or two. A node being dragged meanwhile
    // keeps its drag: the rearranging waits for the drop, and the nodes the
    // user moved stay where they were put (#501, as an Automatic layout did).
    await new Promise<void>((done) => afterDrag(done));
    const { placed, other } = movedSince(movesBefore);
    if (other) {
      notify("The graph changed while show_graph's arrangement was on its way, so nothing was rearranged");
      return;
    }
    const { edges } = useModelStore.getState();
    const { direction } = useGraphSettings.getState();
    before = nodesOnScreen();
    // Over the nodes as the canvas has them, which are the custom layout's.
    // Over copies: a layout may move the nodes it is given in place, and
    // `before` is what Undo puts back.
    const copies = before.map((n) => ({ ...n, position: { ...n.position } }));
    after = applyLayout(style, copies, edges, { direction }).map((n) =>
      placed.has(n.id) ? { ...n, position: { ...placed.get(n.id)! } } : n,
    );
    description = `Rearranged in the ${layoutStyleLabel(style)} style`;
  } else {
    before = nodesOnScreen();
    after = flipNodes(before, action === "flipY" ? "y" : "x");
    if (usesFlatPositions()) autoSizeGroups(after);
    else fitFramesAndMakeRoom(after);
    description = action === "flipY" ? "Flipped up–down" : "Flipped left–right";
  }
  const s = useModelStore.getState();
  s.setNodes(before);
  recordAction("Positions before " + description.toLowerCase(), { edit: false, moves: true });
  s.setNodes(after);
  recordAction(description, { moves: true });
  // The view follows the new places (#895). Not through fitViewToNewLayout:
  // saving them counts as a move (B9), which that reads as the user's.
  await savePositions(after);
  useModelStore.setState((st) => ({ graphFitSeq: st.graphFitSeq + 1 }));
}
