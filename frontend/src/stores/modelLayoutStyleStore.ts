/**
 * Each model's own automatic style and direction (#607).
 *
 * A style picked in the graph toolbar's Automatic ▾ changes only the model you
 * have open. The default for every other model stays in Settings ▸ Appearance
 * ▸ How models are arranged (graphLayoutDefaultStore). Before #607 a pick on
 * the toolbar carried over to every model opened afterwards (review bug B1),
 * and one made in Custom was forgotten at the next reload (B7).
 *
 * The direction is kept with it: it is the Layered style's, and picking
 * Standard (which always flows bottom-to-top) no longer throws the chosen
 * direction away (B6).
 *
 * Remembered per browser, keyed by the model's path; inside the Mac app the
 * app keeps `psyneuview.` keys across launches.
 */

import type { GraphDirection, LayoutStyle } from "@/stores/graphSettingsStore";
import { isLayoutStyle } from "@/stores/graphLayoutDefaultStore";

export const MODEL_LAYOUT_STYLE_KEY = "psyneuview.graph.layoutStyleByModel";

export interface ModelLayoutChoice {
  style?: LayoutStyle;
  direction?: GraphDirection;
  /** A style of your own (#914), by id; `style` is the built-in it is based on. */
  userStyle?: string;
}

const DIRECTIONS: GraphDirection[] = ["TB", "BT", "LR", "RL"];

function readAll(): Record<string, ModelLayoutChoice> {
  try {
    const raw = localStorage.getItem(MODEL_LAYOUT_STYLE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, ModelLayoutChoice>): void {
  try {
    localStorage.setItem(MODEL_LAYOUT_STYLE_KEY, JSON.stringify(all));
  } catch {
    // Storage blocked: the choice holds for this page.
  }
}

/** What the model at `path` was given, cleaned of anything unknown. */
export function modelLayoutChoice(path: string | null | undefined): ModelLayoutChoice {
  if (!path) return {};
  const got = readAll()[path] ?? {};
  return {
    ...(isLayoutStyle(got.style) ? { style: got.style } : {}),
    ...(got.direction && DIRECTIONS.includes(got.direction) ? { direction: got.direction } : {}),
    ...(typeof got.userStyle === "string" && got.userStyle ? { userStyle: got.userStyle } : {}),
  };
}

/** Remember part of a model's choice; the rest stays as it was. */
export function rememberModelLayoutChoice(path: string | null | undefined, choice: ModelLayoutChoice): void {
  if (!path) return;
  const all = readAll();
  all[path] = { ...all[path], ...choice };
  if ("userStyle" in choice && !choice.userStyle) delete all[path].userStyle;
  writeAll(all);
}

/** Every style a model has been given, for the developer-styles notice. */
export function stylesInUse(): LayoutStyle[] {
  return Object.values(readAll())
    .map((c) => c.style)
    .filter((s): s is LayoutStyle => isLayoutStyle(s));
}
