/**
 * Putting a model's own automatic style and direction in place (#607).
 *
 * The values live in modelLayoutStyleStore; the graph is drawn from the graph
 * settings store's `layoutStyle` and `direction`, so on opening a model those
 * are set from its choice, or from Settings' default when it has none.
 */

import { useGraphSettings, type GraphDirection, type LayoutStyle } from "@/stores/graphSettingsStore";
import { useGraphLayoutDefaultStore } from "@/stores/graphLayoutDefaultStore";
import { modelLayoutChoice, rememberModelLayoutChoice } from "@/stores/modelLayoutStyleStore";
import { findUserStyle, useUserLayoutStylesStore, type UserLayoutStyle } from "@/stores/userLayoutStylesStore";

/** The direction the Layered style starts in, as before #607. */
export const DEFAULT_DIRECTION: GraphDirection = "BT";

/**
 * The direction the graph is drawn in for `style`: Standard always flows
 * bottom-to-top, as show_graph does; Layered uses the model's choice.
 */
export function drawnDirection(style: LayoutStyle, chosen: GraphDirection | undefined): GraphDirection {
  return style === "showgraph" ? "BT" : (chosen ?? DEFAULT_DIRECTION);
}

/**
 * The style and direction for the model at `path`, and the style of your own
 * (#914) when that is what arranges it: the model's own choice; else a style
 * saved with the model; else a built-in style its layout names (#913); else
 * Settings' default.
 */
export function layoutChoiceFor(path: string | null | undefined): {
  style: LayoutStyle;
  direction: GraphDirection;
  recipe: UserLayoutStyle | null;
} {
  const choice = modelLayoutChoice(path);
  const fromRecipe = (recipe: UserLayoutStyle) => ({
    style: recipe.basedOn as LayoutStyle,
    direction: recipe.direction,
    recipe,
  });
  const own = findUserStyle(choice.userStyle, path);
  if (own) return fromRecipe(own);
  if (choice.style) return { style: choice.style, direction: drawnDirection(choice.style, choice.direction), recipe: null };
  const saved = useUserLayoutStylesStore.getState().modelStyle;
  if (saved && path && saved.filePath === path) return fromRecipe(saved.style);
  // #913: a built-in style the model's layout names (EGO keeps show_graph's).
  const builtIn = useUserLayoutStylesStore.getState().modelBuiltIn;
  if (builtIn && path && builtIn.filePath === path) {
    return { style: builtIn.style, direction: drawnDirection(builtIn.style, choice.direction), recipe: null };
  }
  const def = useGraphLayoutDefaultStore.getState();
  const defaultRecipe = findUserStyle(def.userStyle);
  if (defaultRecipe) return fromRecipe(defaultRecipe);
  return { style: def.style, direction: drawnDirection(def.style, choice.direction), recipe: null };
}

/** Set the graph settings to the model's choice (on opening it, or when its style changes). */
export function applyModelLayoutChoice(path: string | null | undefined): void {
  const { style, direction, recipe } = layoutChoiceFor(path);
  const g = useGraphSettings.getState();
  if (g.layoutStyle !== style) g.setLayoutStyle(style);
  if (g.direction !== direction) g.setDirection(direction);
  if (useUserLayoutStylesStore.getState().active !== recipe) useUserLayoutStylesStore.getState().setActive(recipe);
}

/** Give the model at `path` the style `style`, and draw in it (#607 B1, B6, B7). */
export function setModelStyle(path: string | null | undefined, style: LayoutStyle): void {
  rememberModelLayoutChoice(path, { style, userStyle: undefined });
  applyModelLayoutChoice(path);
}

/** Give the model at `path` your style `id` (#914), and draw in it. */
export function setModelUserStyle(path: string | null | undefined, id: string): void {
  const recipe = findUserStyle(id, path);
  if (!recipe) return;
  rememberModelLayoutChoice(path, { style: recipe.basedOn, userStyle: id });
  applyModelLayoutChoice(path);
}

/** Give the model at `path` the Layered direction `direction`. */
export function setModelDirection(path: string | null | undefined, direction: GraphDirection): void {
  // A direction picked for a built-in style; a style of your own has its own (#914).
  rememberModelLayoutChoice(path, { direction, ...(modelLayoutChoice(path).userStyle ? { userStyle: undefined, style: modelLayoutChoice(path).style } : {}) });
  useUserLayoutStylesStore.getState().setActive(null);
  useGraphSettings.getState().setDirection(direction);
}

/** Whether the open model has a style of its own, rather than Settings' default. */
export function modelHasOwnStyle(path: string | null | undefined): boolean {
  const choice = modelLayoutChoice(path);
  return choice.style !== undefined || choice.userStyle !== undefined;
}
