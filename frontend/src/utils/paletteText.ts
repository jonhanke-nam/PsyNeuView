/**
 * Words the Components panel shows about a component (#622, #626).
 */
import {
  collectAllDefs,
  isFunctionType,
  isProjectionType,
  PNL_TAXONOMY_TREE,
  type PnlObjectDef,
} from "@/constants/pnlTypes";

/**
 * A row's name in full, for its tooltip, since the row may cut it short
 * (#622). A base row shows the class name with a "base" tag; any other row
 * shows its label, so the class name follows when it is different.
 */
export function rowFullName(item: Pick<PnlObjectDef, "type" | "label">, isDefault = false): string {
  if (isDefault) return `${item.type} (base)`;
  const label = item.label || item.type;
  return label === item.type ? label : `${label} (${item.type})`;
}

/** The kinds of component the panel lists, each placed its own way (#626). */
export type PaletteKind = "node" | "function" | "projection" | "port";

/** Which kind a component is, by its top-level group in the panel. */
export function paletteKind(type: string): PaletteKind {
  if (isFunctionType(type)) return "function";
  if (isProjectionType(type)) return "projection";
  if (PORT_TYPES.has(type)) return "port";
  return "node";
}

const PORT_TYPES: Set<string> = new Set(
  collectAllDefs(PNL_TAXONOMY_TREE.filter((n) => n.id === "ports")).map((d) => d.type),
);

/**
 * How to put a component of this kind into the model, as it works today
 * (#626). A projection is described only by its drop route: clicking one in
 * the panel doesn't make a working projection (#618). A port is listed only
 * with Show ports on; it goes on a mechanism, which the panel can't do (#619).
 */
export const PLACE_HINTS: Record<PaletteKind, string> = {
  node: "drag onto the graph, or click it and then click where it goes",
  function: "drag onto a mechanism, or click it and then click a mechanism",
  projection: "drag onto the node that receives it, then click the node that sends it",
  port: "a port belongs to a mechanism; this panel can't add one to a mechanism",
};

/** A component row's tooltip: its name in full, then how to place it. */
export function rowTooltip(item: Pick<PnlObjectDef, "type" | "label">, isDefault = false): string {
  return `${rowFullName(item, isDefault)} — ${PLACE_HINTS[paletteKind(item.type)]}`;
}

/** A strip shortcut's tooltip (#372): which shortcut, the name, how to place it. */
export function shortcutTooltip(item: Pick<PnlObjectDef, "type" | "label">, shortcut: "favourite" | "recent"): string {
  const hint = PLACE_HINTS[paletteKind(item.type)];
  const what = shortcut === "favourite" ? "Favourite" : "Recently used";
  return `${what}: ${item.label || item.type}. ${hint.charAt(0).toUpperCase()}${hint.slice(1)}`;
}
