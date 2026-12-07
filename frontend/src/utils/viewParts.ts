/**
 * The learning and controller parts of a composition, and which of them the
 * graph leaves out (#527).
 *
 * PsyNeuLink's show_graph() draws a composition's learning parts only with
 * `show_learning`, and its controller only with `show_controller`. A learning
 * pathway's TARGET input, its comparator (prediction error) and its learning
 * mechanism are ordinary nodes of the composition, though, so the canvas drew
 * them whatever the Learning choice said, and the two pictures disagreed.
 * The canvas and the show_graph tab now share one Learning and one Controller
 * choice (stores/graphSettingsStore.ts), and this decides which nodes each
 * choice covers.
 *
 * Learning parts: the composition's learning mechanisms as the backend lists
 * them, and any node PsyNeuLink gives a learning role (LEARNING,
 * LEARNING_OBJECTIVE, TARGET, TARGET_INPUT). The learned projections' diamonds
 * and the learning projections are drawn only with learning shown already.
 *
 * Controller parts: the composition's controller and its objective mechanism,
 * which is a node of the composition (role CONTROLLER_OBJECTIVE). A control
 * mechanism that is an ordinary node (Gilzenrat's LC) is not the
 * composition's controller; show_graph draws it either way, and so does the
 * canvas.
 */

/** Roles PsyNeuLink gives the nodes a learning pathway makes. */
export const LEARNING_ROLES: ReadonlySet<string> = new Set(["LEARNING", "LEARNING_OBJECTIVE", "TARGET", "TARGET_INPUT"]);

/** Roles of the composition controller's own nodes. */
export const CONTROLLER_ROLES: ReadonlySet<string> = new Set(["CONTROLLER", "CONTROLLER_OBJECTIVE"]);

/** The parts of a serialized composition this needs (see sandbox_worker.serialize_composition). */
export interface CompositionParts {
  isAutodiff?: boolean;
  nodes?: { name: string; kind?: string; roles?: string[] }[];
  learning?: { mechanisms?: { name: string }[] } | null;
  controller?: { mechanism?: { name: string } | null; objectiveMechanism?: { name: string } | null } | null;
}

export interface ViewPartChoices {
  showLearning: boolean;
  showController: boolean;
}

/** The node names a choice leaves out, by part. */
export interface HiddenParts {
  learning: Set<string>;
  controller: Set<string>;
}

const hasRole = (roles: string[] | undefined, set: ReadonlySet<string>) => (roles ?? []).some((r) => set.has(r));

/**
 * The names of a composition's learning parts: its own nodes, and the
 * mechanisms it lists. None for an AutodiffComposition: it learns in PyTorch,
 * and show_graph draws its target and loss nodes (EGO's STATE and LOSS for
 * PREDICTION) whatever `show_learning` says, so the canvas does too.
 */
export function learningPartNames(comp: CompositionParts): Set<string> {
  const names = new Set<string>();
  if (comp.isAutodiff) return names;
  for (const m of comp.learning?.mechanisms ?? []) names.add(m.name);
  for (const n of comp.nodes ?? []) {
    if (n.kind !== "composition" && hasRole(n.roles, LEARNING_ROLES)) names.add(n.name);
  }
  return names;
}

/** The names of a composition's controller parts: the controller and its objective mechanism. */
export function controllerPartNames(comp: CompositionParts): Set<string> {
  const names = new Set<string>();
  const ctrl = comp.controller;
  if (ctrl?.mechanism?.name) names.add(ctrl.mechanism.name);
  if (ctrl?.objectiveMechanism?.name) names.add(ctrl.objectiveMechanism.name);
  for (const n of comp.nodes ?? []) {
    if (n.kind !== "composition" && hasRole(n.roles, CONTROLLER_ROLES)) names.add(n.name);
  }
  return names;
}

/** What the choices leave out of one composition (not its nested ones). */
export function hiddenPartsOf(comp: CompositionParts, choices: ViewPartChoices): HiddenParts {
  return {
    learning: choices.showLearning ? new Set() : learningPartNames(comp),
    controller: choices.showController ? new Set() : controllerPartNames(comp),
  };
}

/** Whether a node is left out. */
export function isHidden(hidden: HiddenParts, name: string): boolean {
  return hidden.learning.has(name) || hidden.controller.has(name);
}

/** A running count of what the graph left out, for the one-line notice. */
export interface HiddenCounts {
  learning: number;
  controller: number;
}

export const NOTHING_HIDDEN: HiddenCounts = { learning: 0, controller: 0 };

/** Add one composition's hidden parts to the counts. */
export function addHidden(counts: HiddenCounts, hidden: HiddenParts): HiddenCounts {
  return { learning: counts.learning + hidden.learning.size, controller: counts.controller + hidden.controller.size };
}

/**
 * The notice's line (#527, principle 3: nothing hidden silently), or null
 * when nothing is hidden. "Learning parts hidden (3 nodes)."
 */
export function hiddenPartsMessage(counts: HiddenCounts): string | null {
  const parts: string[] = [];
  const nodes = (n: number) => `${n} node${n === 1 ? "" : "s"}`;
  if (counts.learning > 0) parts.push(`learning parts (${nodes(counts.learning)})`);
  if (counts.controller > 0) parts.push(`the controller (${nodes(counts.controller)})`);
  if (!parts.length) return null;
  const what = parts.join(" and ");
  return `Hidden on the graph, as in show_graph: ${what}.`;
}
