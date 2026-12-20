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

/** The direction the Layered style starts in, as before #607. */
export const DEFAULT_DIRECTION: GraphDirection = "BT";

/**
 * The direction the graph is drawn in for `style`: Standard always flows
 * bottom-to-top, as show_graph does; Layered uses the model's choice.
 */
export function drawnDirection(style: LayoutStyle, chosen: GraphDirection | undefined): GraphDirection {
  return style === "showgraph" ? "BT" : (chosen ?? DEFAULT_DIRECTION);
}

/** The style and direction for the model at `path`. */
export function layoutChoiceFor(path: string | null | undefined): { style: LayoutStyle; direction: GraphDirection } {
  const choice = modelLayoutChoice(path);
  const style = choice.style ?? useGraphLayoutDefaultStore.getState().style;
  return { style, direction: drawnDirection(style, choice.direction) };
}

/** Set the graph settings to the model's choice (on opening it). */
export function applyModelLayoutChoice(path: string | null | undefined): void {
  const { style, direction } = layoutChoiceFor(path);
  const g = useGraphSettings.getState();
  if (g.layoutStyle !== style) g.setLayoutStyle(style);
  if (g.direction !== direction) g.setDirection(direction);
}

/** Give the model at `path` the style `style`, and draw in it (#607 B1, B6, B7). */
export function setModelStyle(path: string | null | undefined, style: LayoutStyle): void {
  rememberModelLayoutChoice(path, { style });
  const direction = drawnDirection(style, modelLayoutChoice(path).direction);
  const g = useGraphSettings.getState();
  g.setLayoutStyle(style);
  if (g.direction !== direction) g.setDirection(direction);
}

/** Give the model at `path` the Layered direction `direction`. */
export function setModelDirection(path: string | null | undefined, direction: GraphDirection): void {
  rememberModelLayoutChoice(path, { direction });
  useGraphSettings.getState().setDirection(direction);
}

/** Whether the open model has a style of its own, rather than Settings' default. */
export function modelHasOwnStyle(path: string | null | undefined): boolean {
  return modelLayoutChoice(path).style !== undefined;
}
