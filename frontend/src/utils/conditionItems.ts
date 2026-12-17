/**
 * The conditions as Components panel items (#770, step C): the category after
 * Functions, in the groups and words of the list read from the PsyNeuLink in
 * use (conditionCatalogStore), so it can't go out of date.
 */
import type { PnlObjectDef, TaxonomyNode } from "@/constants/pnlTypes";
import { findInSchedule, type Catalog, type CatalogEntry, type NodeNames, type Schedule } from "./schedule";

export const CONDITIONS_CATEGORY = "conditions";
export const CONDITIONS_LABEL = "Conditions";

/** Two of PsyNeuLink's names for one thing, by how many nodes: BeforeNode, BeforeNodes. The first is listed. */
export const SEVERAL: Record<string, string> = { BeforeNode: "BeforeNodes", AfterNode: "AfterNodes" };

/** Whether the panel and the forms offer it for a node, as one that says when it runs or as an order. */
export const offeredForNode = (c: CatalogEntry): boolean => c.known && c.node && !Object.values(SEVERAL).includes(c.type);

let entries = new Map<string, CatalogEntry>();
let groupLabels = new Map<string, string>();

/** Called by conditionCatalogStore with each list it gets. */
export function registerConditions(catalog: Catalog): void {
  entries = new Map(catalog.conditions.filter(offeredForNode).map((c) => [c.type, c]));
  groupLabels = new Map(catalog.groups.map((g) => [g.id, g.label]));
}

export const conditionItem = (type: string): CatalogEntry | undefined => entries.get(type);
export const isConditionType = (type: string): boolean => entries.has(type);

export function conditionDef(type: string): PnlObjectDef | undefined {
  return entries.has(type) ? { type, color: "var(--pnv-text-secondary)", defaults: {}, icon: "◷" } : undefined;
}

/** "Conditions", "After another node": where it sits in the panel. */
export function conditionPath(type: string): string[] {
  const c = entries.get(type);
  return c ? [CONDITIONS_LABEL, groupLabels.get(c.group) ?? c.group] : [];
}

/** The category, or null until the list has come. */
export function conditionsTree(catalog: Catalog | null): TaxonomyNode | null {
  if (!catalog) return null;
  const listed = catalog.conditions.filter(offeredForNode);
  const children = catalog.groups
    .map((g) => ({
      id: `${CONDITIONS_CATEGORY}.${g.id}`,
      label: g.label,
      children: listed.filter((c) => c.group === g.id).map((c) => ({ id: `${CONDITIONS_CATEGORY}.${g.id}.${c.type}`, label: c.label, def: conditionDef(c.type) })),
    }))
    .filter((g) => g.children.length > 0);
  return { id: CONDITIONS_CATEGORY, label: CONDITIONS_LABEL, children };
}

/** What it does, in one sentence, before it has a node or a number: "Runs after another node has run N times." */
export function conditionSays(c: CatalogEntry): string {
  const ordering = c.kind === "ordering";
  const words: Record<string, string> = {
    dependency: "another node", node: "another node", nodes: "another node", dependencies: "several nodes",
    time_scale: "trial", parameter: "value", indices: "", atol: "", comparator: "past", threshold: "a threshold",
    interval: "at set moments of model time",
  };
  const said = (c.sentence ?? "")
    .replace(/:\s*\{conditions?\}/, "")
    .replace("{func}({args}), a function in the code,", "a function in the code")
    .replace(/\{(\w+)(?:\|[^|}]*\|([^}]*))?\}/g, (_, name: string, plural?: string) => (plural ? `N ${plural}` : name === "n" ? "N" : words[name] ?? ""))
    .replace(" is past ", " passes ")
    .replace(/\s+/g, " ")
    .trim();
  return `Runs ${said}.${!ordering && c.note ? ` ${c.note}` : ""}`;
}

/** The question over the fields, once it is on a node. */
export function conditionQuestion(c: CatalogEntry, owner: string): string {
  const several = c.args.some((a) => a.kind === "nodes" && !a.single);
  const one = c.args.some((a) => a.kind === "node" || a.kind === "nodes");
  if (c.type === "BeforeNode") return `Before which node should ${owner} run?`;
  if (c.type === "AfterNode") return `After which node should ${owner} run?`;
  if (c.type === "WithNode") return `With which node should ${owner} run?`;
  if (c.type === "AddEdgeTo") return `Which node should wait for ${owner}?`;
  if (c.type === "RemoveEdgeFrom") return `Which node should ${owner} not wait for?`;
  if (!one) return `When should ${owner} run?`;
  if (/^after /.test(c.sentence ?? "")) return `After which ${several ? "nodes" : "node"} should ${owner} run?`;
  return `Which ${several ? "nodes" : "node"} should ${owner} watch?`;
}

/** Whether there is anything to choose before it is written. */
export const asksFor = (c: CatalogEntry): boolean => c.args.some((a) => !a.optional && a.kind !== "other") || c.type === "TimeInterval";

export const asksFunction = (c: CatalogEntry): boolean => c.args.some((a) => a.kind === "function");

/** Run in the backend's tests, so it works as it stands. */
export const FUNCTION_EXAMPLE = "def ready(node, context=None):\n    return node.parameters.value.get(context)[0][0] > 0.5";
export const NO_FUNCTION = "The code has no function this can ask. Write one in the code first: one that takes a node and answers True or False.";

/** The field a click on a node of the graph fills in. */
export const nodeField = (c: CatalogEntry | undefined) => c?.args.find((a) => a.kind === "node" || a.kind === "nodes");

export interface GraphNode {
  id: string;
  type?: string;
  data?: unknown;
}

export interface Target {
  schedule: Schedule;
  name: string;
  varName: string;
}

/** Where a condition dropped on this node goes, or why it can't go there. */
export function conditionTarget(node: GraphNode, type: string, schedules: Schedule[]): Target | { refusal: string } {
  const entry = conditionItem(type);
  const data = (node.data ?? {}) as NodeNames;
  const label = data.label || data.varName || node.id;
  const why = (refusal: string) => ({ refusal });
  if (node.type === "learnedProjectionNode") return why("A projection can't have a condition: PsyNeuLink runs it when the node it goes to runs.");
  if (node.type !== "mechanismNode" && node.type !== "compositionNode") return why(`${label} is part of how PsyNeuLink runs a composition, and can't have a condition.`);
  const at = findInSchedule(schedules, data);
  if (!at) {
    if (schedules.some((s) => s.controller?.name === label)) return why(`${label} is a controller: PsyNeuLink runs it before or after each trial, so it can't have a condition.`);
    if (schedules.some((s) => s.path.length === 0 && s.name === label)) return why(`${label} is the whole model. A condition goes on one of its nodes.`);
    return why(`${label} isn't a node of a composition, so nothing schedules it.`);
  }
  const { schedule, name } = at;
  const found = schedule.nodes.find((n) => n.name === name)!;
  if (!schedule.codeVar) return why(`${schedule.name} sets its own schedule, so ${name} can't be given a condition here.`);
  if (!found.varName) return why(`The code makes ${name} without a name of its own, so a condition can only be added in the code.`);
  if (found.learning) return why(`PsyNeuLink adds ${name} for learning, and runs it only then.`);
  const nested = schedule.path.length > 0 || schedules.some((s) => s.path.includes(schedule.name));
  if (entry?.group === "clock" && nested) return why("PsyNeuLink takes conditions in model time only in a model with no composition inside another.");
  if (entry?.kind === "condition") {
    const own = schedule.conditions.find((c) => c.owner === name);
    if (own && !own.editable) return why(`${name} has a condition that only its code can change. ${own.why ?? ""}`.trim());
  }
  if (entry && asksFunction(entry) && !schedule.functions?.length) return why(NO_FUNCTION);
  if (nodeField(entry) && pickable(schedule, entry!, name).length === 0) return why(`${schedule.name} has no other node for ${name} to go by.`);
  return { schedule, name, varName: found.varName };
}

/** The nodes it can name: any of its composition's that the code names; an order is always with another. */
export function pickable(schedule: Schedule, entry: CatalogEntry, owner: string | null) {
  return schedule.nodes.filter((n) => n.varName && !n.learning && n.name !== owner);
}

