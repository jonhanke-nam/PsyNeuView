/**
 * A composition's controller, as "Add a controller to this composition…"
 * edits it (#658). Pure: no stores, so the model store can use it while
 * reading a model, and the tests can use it without one.
 *
 * The dialog's draft becomes the backend's `set_controller` change, which
 * writes PsyNeuLink's own `comp.add_controller(pnl.OptimizationControlMechanism(...))`.
 */

export type Objective = "default" | "sum" | "ratio";
export type Direction = "maximize" | "minimize";

export interface ControlNode {
  varName: string;
  name: string;
  type: string;
  outputPorts: { name: string; shape?: number[] }[];
  parameterPorts: { name: string; shape?: number[] }[];
  /** The node's current parameter values, where they are plain numbers. */
  numbers: Record<string, number>;
}

/** What the backend says about a composition's controller (sandbox_worker._controller_settings). */
export interface ControllerSettings {
  type?: string;
  monitored?: { node: string; nodeVar?: string | null; port: string }[];
  controlSignals?: {
    node: string;
    nodeVar?: string | null;
    parameter: string;
    values?: number[];
    range?: { start: number; stop: number; step: number };
  }[];
  objective?: Objective | "other";
  objectiveFunction?: string;
  search?: string;
  direction?: Direction;
}

export interface CompositionControlInfo {
  name: string;
  nodes: ControlNode[];
  controller: null | {
    name: string;
    varName?: string;
    settings?: ControllerSettings;
  };
}

/** A control signal in the dialog: values typed as text, or a range. */
export interface DraftSignal {
  node: string;
  parameter: string;
  mode: "values" | "range";
  values: string;
  start: string;
  stop: string;
  step: string;
}

export interface DraftMonitor {
  node: string;
  port: string;
}

export interface ControllerDraft {
  monitor: DraftMonitor[];
  signals: DraftSignal[];
  objective: Objective;
  direction: Direction;
}

/** The most combinations a grid search may try (the backend's MAX_COMBINATIONS). */
export const MAX_COMBINATIONS = 10_000;

const cleanName = (s: string) => s.replace(/-\d+$/, "");

/** From one composition in the backend's model: its mechanisms and controller. */
export function controlInfoOf(comp: any): CompositionControlInfo {
  const nodes: ControlNode[] = [];
  for (const n of comp?.nodes ?? []) {
    if (!n || n.kind !== "mechanism" || !n.varName) continue;
    const numbers: Record<string, number> = {};
    for (const source of [n.function?.params, n.params]) {
      for (const [k, v] of Object.entries(source ?? {})) {
        const x = Array.isArray(v) && v.length === 1 ? v[0] : v;
        if (typeof x === "number" && Number.isFinite(x) && !(k in numbers)) numbers[k] = x;
      }
    }
    nodes.push({
      varName: n.varName,
      name: cleanName(n.name ?? n.varName),
      type: n.type ?? "",
      outputPorts: n.outputPorts ?? [],
      parameterPorts: n.parameterPorts ?? [],
      numbers,
    });
  }
  const ctrl = comp?.controller;
  return {
    name: cleanName(comp?.name ?? comp?.varName ?? ""),
    nodes,
    controller: ctrl?.mechanism
      ? { name: cleanName(ctrl.mechanism.name), varName: ctrl.mechanism.varName, settings: ctrl.settings }
      : null,
  };
}

/** Numbers to try for a parameter: half, the current value, and double; 0.5, 1, 2 without one. */
export function suggestedValues(current: number | undefined): string {
  if (current === undefined || current === 0) return "0.5, 1, 2";
  return [current / 2, current, current * 2].map((v) => String(+v.toPrecision(6))).join(", ");
}

export function newSignal(node: ControlNode, parameter: string): DraftSignal {
  return {
    node: node.varName,
    parameter,
    mode: "values",
    values: suggestedValues(node.numbers[parameter]),
    start: "0.5",
    stop: "2",
    step: "0.5",
  };
}

/** The values typed, as numbers; null when any part isn't a number. */
export function parseValues(text: string): number[] | null {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  if (!parts.length) return null;
  const numbers = parts.map(Number);
  return numbers.every((n) => Number.isFinite(n)) ? numbers : null;
}

/** How many values a signal tries, or a reason it tries none. */
export function signalCount(s: DraftSignal): number | string {
  if (s.mode === "values") {
    const v = parseValues(s.values);
    return v ? v.length : "Type numbers separated by commas";
  }
  const [a, b, c] = [Number(s.start), Number(s.stop), Number(s.step)];
  if (![a, b, c].every(Number.isFinite) || s.start === "" || s.stop === "" || s.step === "") return "Give a start, an end and a step";
  if (c <= 0) return "The step must be more than 0";
  if (b < a) return "The end must not be below the start";
  return Math.floor((b - a) / c + 1e-9) + 1;
}

/** Whether a monitored output is one number (PsyNeuLink's default objective needs one). */
function singleNumber(nodes: ControlNode[], m: DraftMonitor): boolean {
  const node = nodes.find((n) => n.varName === m.node);
  const port = node?.outputPorts.find((p) => p.name === m.port) ?? node?.outputPorts[0];
  const size = (port?.shape ?? []).reduce((a, b) => a * b, 1);
  return !port?.shape || size <= 1;
}

/** Why an objective can't be used with what is monitored, or null when it can. */
export function objectiveBlock(objective: Objective, monitor: DraftMonitor[], nodes: ControlNode[]): string | null {
  if (objective === "default") {
    if (monitor.length !== 1) return "PsyNeuLink's default uses one monitored output";
    if (!singleNumber(nodes, monitor[0])) return "PsyNeuLink's default needs an output that is a single number";
  }
  if (objective === "ratio" && monitor.length !== 2) return "Reward rate divides one monitored output by another: choose two";
  if (objective === "sum" && monitor.length > 1 && !monitor.every((m) => singleNumber(nodes, m))) {
    return "Adding several outputs needs each to be a single number";
  }
  return null;
}

/** The objective to start with: PsyNeuLink's default where it applies, else the sum. */
export function defaultObjective(monitor: DraftMonitor[], nodes: ControlNode[]): Objective {
  return objectiveBlock("default", monitor, nodes) ? "sum" : "default";
}

/** Everything wrong with the draft, in plain words; empty when it can be written. */
export function draftProblems(d: ControllerDraft, nodes: ControlNode[]): string[] {
  const problems: string[] = [];
  if (!d.monitor.length) problems.push("Choose at least one output to monitor");
  if (!d.signals.length) problems.push("Choose at least one parameter to control");
  let combinations = 1;
  for (const s of d.signals) {
    const n = signalCount(s);
    if (typeof n === "string") problems.push(`${s.parameter} on ${s.node}: ${n}`);
    else combinations *= n;
  }
  if (combinations > MAX_COMBINATIONS) {
    problems.push(`That is ${combinations.toLocaleString()} combinations to try on every trial; at most ${MAX_COMBINATIONS.toLocaleString()}`);
  }
  if (d.monitor.length) {
    const block = objectiveBlock(d.objective, d.monitor, nodes);
    if (block) problems.push(block);
  }
  return problems;
}

/** The backend change for the draft (file_writer's `set_controller`). */
export function controllerChange(composition: string, d: ControllerDraft) {
  return {
    action: "set_controller",
    composition,
    monitor: d.monitor.map((m) => ({ node: m.node, port: m.port || undefined })),
    control_signals: d.signals.map((s) =>
      s.mode === "values"
        ? { node: s.node, parameter: s.parameter, values: parseValues(s.values) ?? [] }
        : { node: s.node, parameter: s.parameter, range: { start: Number(s.start), stop: Number(s.stop), step: Number(s.step) } },
    ),
    objective: d.objective,
    direction: d.direction,
    search: "grid",
  };
}

/** The dialog's starting draft: the controller the composition has, else nothing chosen. */
export function draftFrom(info: CompositionControlInfo): ControllerDraft {
  const settings = info.controller?.settings;
  const byName = (name: string, varName?: string | null) =>
    info.nodes.find((n) => n.varName === varName) ?? info.nodes.find((n) => n.name === cleanName(name));
  const monitor: DraftMonitor[] = [];
  for (const m of settings?.monitored ?? []) {
    const node = byName(m.node, m.nodeVar);
    if (node) monitor.push({ node: node.varName, port: m.port });
  }
  const signals: DraftSignal[] = [];
  for (const s of settings?.controlSignals ?? []) {
    const node = byName(s.node, s.nodeVar);
    if (!node) continue;
    const base = newSignal(node, s.parameter);
    if (s.range) {
      signals.push({ ...base, mode: "range", start: String(s.range.start), stop: String(s.range.stop), step: String(s.range.step) });
    } else if (s.values?.length) {
      signals.push({ ...base, values: s.values.join(", ") });
    } else {
      signals.push(base);
    }
  }
  const objective = settings?.objective;
  return {
    monitor,
    signals,
    objective: objective && objective !== "other" ? objective : defaultObjective(monitor, info.nodes),
    direction: settings?.direction ?? "maximize",
  };
}
