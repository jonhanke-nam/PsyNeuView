/**
 * Words the Components panel shows about a component (#622, #626).
 */
import {
  collectAllDefs,
  isFunctionType,
  isProjectionType,
  PNL_TAXONOMY_TREE,
  type PnlObjectDef,
  type TaxonomyNode,
} from "@/constants/pnlTypes";
import { conditionItem, conditionPath, conditionSays, isConditionType } from "./conditionItems";

/**
 * #608 decision 3: names. The panel shows PsyNeuLink's class names by
 * default; Settings ▸ Appearance ▸ Components panel ▸ Names in the panel can
 * show short names within a group instead ("Transfer" under Mechanisms ▸
 * Processing). That is cosmetic only: search, the results and their order,
 * what is picked up and the code written are the same either way, and the
 * tooltip always gives the class name.
 */
export type NameMode = "full" | "short";

/** Each leaf's groups, outermost first ("Mechanisms", "Processing", …). */
export const GROUP_PATHS: Record<string, string[]> = (() => {
  const out: Record<string, string[]> = {};
  const walk = (nodes: TaxonomyNode[], path: string[]) => {
    for (const n of nodes) {
      if (n.def && !n.children) out[n.def.type] = path;
      if (n.children) walk(n.children, [...path, n.label]);
    }
  };
  walk(PNL_TAXONOMY_TREE, []);
  return out;
})();

/** "RecurrentTransfer" -> "Recurrent Transfer"; "LCA" stays; "OneHot" -> "One Hot". */
function spaced(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
}

/** The kind's suffixes a short name drops: a mechanism's "Mechanism", a function's "Function". */
const KIND_SUFFIXES = ["Mechanism", "Projection", "Composition", "Function"];

/**
 * A class's short name within its group: the kind's suffix dropped
 * ("TransferMechanism" -> "Transfer"), then the group's own word, or the
 * start of it ("GradientOptimization" in Optimization -> "Gradient",
 * "NormalDist" in Distribution -> "Normal"), with readable spacing. A name
 * that would be left empty keeps its class name ("Composition", "DDM").
 */
export function shortName(type: string, path: string[] = GROUP_PATHS[type] ?? []): string {
  let name = type;
  for (const suffix of KIND_SUFFIXES) {
    if (name.endsWith(suffix) && name.length > suffix.length) {
      name = name.slice(0, -suffix.length);
      break;
    }
  }
  const group = path[path.length - 1];
  if (group) {
    // The group's word, or its first four letters or more ("Dist" of "Distribution").
    const word = group.replace(/[^A-Za-z]/g, "");
    for (let n = word.length; n >= 4; n--) {
      const tail = word.slice(0, n);
      const rest = name.slice(0, -tail.length);
      // Never down to just a kind's word ("CompositionFunctionApproximator").
      if (name.endsWith(tail) && rest && !KIND_SUFFIXES.includes(rest)) {
        name = rest;
        break;
      }
    }
  }
  return spaced(name);
}

/** The name a row shows, by the setting. */
export function displayName(type: string, mode: NameMode): string {
  // #770: a condition goes by what it does, whatever the setting; its
  // PsyNeuLink name is in its tooltip and beside it in search results.
  const condition = conditionItem(type);
  if (condition) return condition.label;
  return mode === "short" ? shortName(type) : type;
}

/** A row's place, for a search result: its groups, in grey ("Functions ▸ Transfer"). */
export function groupPathText(type: string): string {
  if (isConditionType(type)) return `${type} · ${conditionPath(type).join(" ▸ ")}`;
  return (GROUP_PATHS[type] ?? []).join(" ▸ ");
}

/**
 * Whether a component matches a search: its class name, its short name and
 * its groups' names count equally, whatever the panel shows (#608
 * decision 3), so the results never depend on the names setting.
 */
export function matchesSearch(type: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return false;
  const condition = conditionItem(type);
  const words = (condition ? [type, condition.label, ...conditionPath(type)] : [type, shortName(type), ...(GROUP_PATHS[type] ?? [])]).map((w) => w.toLowerCase());
  return words.some((w) => w.includes(q) || w.replace(/\s+/g, "").includes(q.replace(/\s+/g, "")));
}

/** #608 decision 11: a search for the Favorites, in either spelling ("favo…"). */
export function searchesFavorites(query: string): boolean {
  const q = query.trim().toLowerCase();
  return q.length >= 4 && ["favorites", "favourites"].some((w) => w.startsWith(q));
}

/** A row's name in full, for its tooltip: always the class name (#622, decision 3). */
export function rowFullName(item: Pick<PnlObjectDef, "type">, isDefault = false): string {
  return isDefault ? `${item.type} (base)` : item.type;
}

/** The kinds of component the panel lists, each placed its own way (#626). */
export type PaletteKind = "node" | "function" | "projection" | "port" | "condition";

/** Which kind a component is, by its top-level group in the panel. */
export function paletteKind(type: string): PaletteKind {
  if (isFunctionType(type)) return "function";
  if (isProjectionType(type)) return "projection";
  if (PORT_TYPES.has(type)) return "port";
  if (isConditionType(type)) return "condition";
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
  // #618: clicking it picks it up; Settings ▸ General ▸ Connecting with a
  // projection says which end is clicked first.
  projection: "click it, then click the two nodes it connects (or drag it onto one of them, then click the other)",
  condition: "drag onto the node that waits, or click it and then click that node",
  port: "a port belongs to a mechanism; this panel can't add one to a mechanism",
};

/** #624: why nothing can be added to the open model. */
export const READ_ONLY_NOTE = "This model is read-only. Save a copy to edit.";

/** A component row's tooltip: its name in full, then how to place it. */
export function rowTooltip(item: Pick<PnlObjectDef, "type" | "advanced">, isDefault = false): string {
  const condition = conditionItem(item.type);
  if (condition) return `${condition.label} — ${item.type}. ${conditionSays(condition)} To add it, ${PLACE_HINTS.condition}.`;
  const base = `${rowFullName(item, isDefault)} — ${PLACE_HINTS[paletteKind(item.type)]}`;
  // #620: an advanced component says what usually creates it.
  return item.advanced ? `${base}. ${item.advanced}` : base;
}

/** A strip shortcut's tooltip (#372): which shortcut, the class, how to place it. */
export function shortcutTooltip(item: Pick<PnlObjectDef, "type">, shortcut: "favourite" | "recent"): string {
  const hint = PLACE_HINTS[paletteKind(item.type)];
  // #608 decision 11: "Favorite" (US) and "Recent", as everywhere in the panel.
  const what = shortcut === "favourite" ? "Favorite" : "Recent";
  const condition = conditionItem(item.type);
  return `${what}: ${condition ? `${condition.label} (${item.type})` : item.type}. ${hint.charAt(0).toUpperCase()}${hint.slice(1)}`;
}

/** #608 decision 1: a strip category's tooltip says what the icon does. */
export function categoryTooltip(label: string): string {
  return `${label}: choose one to add`;
}

/**
 * Items whose availability the model runner is asked about (#620):
 * left out until it says this PsyNeuLink can make them.
 */
const CHECKED_TYPES = new Set(["KohonenMechanism", "KohonenLearningMechanism"]);

/**
 * Whether the panel lists this item now. One this PsyNeuLink can't make is
 * still listed, greyed, its tooltip giving the runner's reason
 * (`unavailable[type]`), so it is plain why it can't be added; the checked
 * ones wait for the runner's answer.
 */
export function itemShown(
  def: Pick<PnlObjectDef, "type" | "advanced">,
  showAdvanced: boolean,
  unavailable: Record<string, string> | null,
): boolean {
  if (def.advanced && !showAdvanced) return false;
  if (CHECKED_TYPES.has(def.type)) return unavailable !== null;
  return true;
}
