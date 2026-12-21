/**
 * Your own automatic layout styles (#914).
 *
 * An automatic style is a recipe that arranges any model, and is applied again
 * whenever the model changes; a custom layout, by contrast, is fixed
 * hand-placed positions. Besides the built-in styles (Standard, and in
 * Developer mode the others), people make their own: a built-in style to
 * start from and the settings changed from it. Every value starts at
 * Standard's, so only what is wanted is changed.
 *
 * A style belongs to the person who made it, in every model they open
 * (remembered per browser; inside the Mac app the app keeps `psyneuview.`
 * keys across launches). "Save with this model" also keeps a copy beside the
 * model, in its layout file, so people it is shared with see the same
 * arrangement: `modelStyle`, read when the model loads.
 *
 * Which style a model uses is in modelLayoutStyleStore (this model only) and
 * graphLayoutDefaultStore (the default for new models); `active` is the one
 * arranging the open model, which applyLayout and the lines read.
 */

import { create } from "zustand";
import type { EdgeRouting, GraphDirection, LayoutStyle } from "@/stores/graphSettingsStore";
import { recordSettingChanged } from "@/utils/activityLog";

export const USER_LAYOUT_STYLES_KEY = "psyneuview.graph.userLayoutStyles";
/** How a style is named where a built-in style's id goes: `user:<id>`. */
export const USER_STYLE_PREFIX = "user:";

/** The built-in styles a style can start from. show_graph's places nodes itself, so has no recipe. */
export type BaseStyle = Exclude<LayoutStyle, "showgraph">;

export interface UserLayoutStyle {
  id: string;
  name: string;
  basedOn: BaseStyle;
  direction: GraphDirection;
  /** Space between rows, px. */
  rowGap: number;
  /** Space between nodes in a row, px. */
  nodeGap: number;
  /** Inputs on the bottom and outputs on top. */
  ioRows: boolean;
  /** A loop's nodes in rows of their own (#915). */
  loopRows: boolean;
  /** How lines are drawn, or null for the Lines ▾ setting. */
  lines: EdgeRouting | null;
}

/** Standard's own values: a new style starts from these. */
export const STANDARD_RECIPE: Omit<UserLayoutStyle, "id" | "name"> = {
  basedOn: "layered",
  direction: "BT",
  rowGap: 120,
  nodeGap: 60,
  ioRows: true,
  loopRows: true,
  lines: null,
};

export const GAP_LIMITS = { min: 20, max: 400 };

/** Why a setting doesn't apply to a style based on `base`, or null when it does. */
export function notForBase(setting: "direction" | "rowGap" | "nodeGap" | "ioRows" | "loopRows", base: BaseStyle): string | null {
  if (base === "layered") return null;
  const name = base === "radial" ? "Radial" : "Force";
  const how = base === "radial" ? "in rings" : "by pulling connected nodes together";
  return `${name} arranges nodes ${how}, without rows or a direction`;
}

const DIRECTIONS: GraphDirection[] = ["TB", "BT", "LR", "RL"];
const LINES: EdgeRouting[] = ["straight", "smoothstep", "spline"];
const BASES: BaseStyle[] = ["layered", "radial", "force"];

const clampGap = (v: unknown, fallback: number) =>
  typeof v === "number" && isFinite(v) ? Math.min(GAP_LIMITS.max, Math.max(GAP_LIMITS.min, Math.round(v))) : fallback;

/** A style as read from storage or a model's file, cleaned; null if it isn't one. */
export function cleanStyle(raw: unknown): UserLayoutStyle | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id || typeof r.name !== "string" || !r.name.trim()) return null;
  return {
    id: r.id,
    name: r.name.trim().slice(0, 60),
    basedOn: BASES.includes(r.basedOn as BaseStyle) ? (r.basedOn as BaseStyle) : STANDARD_RECIPE.basedOn,
    direction: DIRECTIONS.includes(r.direction as GraphDirection) ? (r.direction as GraphDirection) : STANDARD_RECIPE.direction,
    rowGap: clampGap(r.rowGap, STANDARD_RECIPE.rowGap),
    nodeGap: clampGap(r.nodeGap, STANDARD_RECIPE.nodeGap),
    ioRows: typeof r.ioRows === "boolean" ? r.ioRows : STANDARD_RECIPE.ioRows,
    loopRows: typeof r.loopRows === "boolean" ? r.loopRows : STANDARD_RECIPE.loopRows,
    lines: LINES.includes(r.lines as EdgeRouting) ? (r.lines as EdgeRouting) : null,
  };
}

export function loadUserStyles(): UserLayoutStyle[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(USER_LAYOUT_STYLES_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.map(cleanStyle).filter((s): s is UserLayoutStyle => s !== null) : [];
  } catch {
    return [];
  }
}

function saveUserStyles(styles: UserLayoutStyle[]): void {
  try {
    localStorage.setItem(USER_LAYOUT_STYLES_KEY, JSON.stringify(styles));
  } catch {
    // Storage blocked: they hold for this page.
  }
}

/** A new id, unlike `taken`. */
export function newStyleId(taken: string[]): string {
  for (let i = 0; ; i++) {
    const id = `s${Date.now().toString(36)}${i ? `-${i}` : ""}`;
    if (!taken.includes(id)) return id;
  }
}

/** Why `name` can't name a style, or null. */
export function styleNameProblem(name: string, others: string[]): string | null {
  const text = name.trim();
  if (!text) return "Give it a name";
  if (text.length > 60) return "At most 60 characters";
  if (["standard", "show_graph", "radial", "force"].includes(text.toLowerCase())) return `"${text}" is a built-in style's name`;
  if (others.some((o) => o.toLowerCase() === text.toLowerCase())) return `There is already a style called "${text}"`;
  return null;
}

interface State {
  styles: UserLayoutStyle[];
  /** The style saved with the open model (#914 Save with this model), if any. */
  modelStyle: { filePath: string; style: UserLayoutStyle } | null;
  /** The built-in style the open model's layout names for its Automatic (#913), if any. */
  modelBuiltIn: { filePath: string; style: LayoutStyle } | null;
  /** The style arranging the open model, when it is one of these rather than a built-in. */
  active: UserLayoutStyle | null;
  save: (style: UserLayoutStyle) => void;
  remove: (id: string) => void;
  setModelStyle: (filePath: string, style: UserLayoutStyle | null) => void;
  setModelBuiltIn: (filePath: string, style: LayoutStyle | null) => void;
  setActive: (style: UserLayoutStyle | null) => void;
}

export const useUserLayoutStylesStore = create<State>((set, get) => ({
  styles: loadUserStyles(),
  modelStyle: null,
  modelBuiltIn: null,
  active: null,
  save: (style) => {
    const styles = get().styles.some((s) => s.id === style.id)
      ? get().styles.map((s) => (s.id === style.id ? style : s))
      : [...get().styles, style];
    saveUserStyles(styles);
    recordSettingChanged("graph-user-layout-styles", styles.length);
    const active = get().active?.id === style.id ? style : get().active;
    set({ styles, active });
  },
  remove: (id) => {
    const styles = get().styles.filter((s) => s.id !== id);
    saveUserStyles(styles);
    recordSettingChanged("graph-user-layout-styles", styles.length);
    set({ styles });
  },
  setModelStyle: (filePath, style) => set({ modelStyle: style ? { filePath, style } : null }),
  setModelBuiltIn: (filePath, style) => set({ modelBuiltIn: style ? { filePath, style } : null }),
  setActive: (style) => set({ active: style }),
}));

/** The style with this id: one of yours, or the one saved with the model at `filePath`. */
export function findUserStyle(id: string | null | undefined, filePath?: string | null): UserLayoutStyle | null {
  if (!id) return null;
  const { styles, modelStyle } = useUserLayoutStylesStore.getState();
  return (
    styles.find((s) => s.id === id) ??
    (modelStyle && (!filePath || modelStyle.filePath === filePath) && modelStyle.style.id === id ? modelStyle.style : null)
  );
}

/** The recipe arranging the open model in `style`, if a style of yours is in use and based on it. */
export function activeRecipe(style: LayoutStyle): UserLayoutStyle | null {
  const active = useUserLayoutStylesStore.getState().active;
  return active && active.basedOn === style ? active : null;
}
