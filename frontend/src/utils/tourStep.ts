/**
 * A guided walkthrough, parsed from data (#1181).
 *
 * The walkthrough itself lives in `src/walkthroughs/*.yaml`, not here. This
 * module only knows how to read one and how to decide whether a step is
 * finished.
 *
 * Why data: #1181's design is **one list, two runners** — the in-app overlay
 * and a Playwright driver in CI walk the same steps, so a UI change that
 * breaks a walkthrough breaks the build. Two runners can only share a list if
 * the list is data; a `done` written as a JS closure could never be read by a
 * test that (rightly) refuses to compile app modules into itself.
 *
 * So `done` is a declarative condition and `act` a declarative action, and the
 * vocabulary of both is deliberately tiny. Every verb added is one two
 * independent runners have to agree on.
 */

import yaml from "js-yaml";

import buildYaml from "@/walkthroughs/build.yaml?raw";
import conflictYaml from "@/walkthroughs/conflict.yaml?raw";
import ddmYaml from "@/walkthroughs/ddm.yaml?raw";
import dynamicsYaml from "@/walkthroughs/dynamics.yaml?raw";
import schedulingYaml from "@/walkthroughs/scheduling.yaml?raw";
import egoYaml from "@/walkthroughs/ego.yaml?raw";
import hebbianYaml from "@/walkthroughs/hebbian.yaml?raw";
import hopfieldYaml from "@/walkthroughs/hopfield.yaml?raw";
import iscciYaml from "@/walkthroughs/iscci.yaml?raw";
import logisticYaml from "@/walkthroughs/logistic.yaml?raw";
import memoryYaml from "@/walkthroughs/memory.yaml?raw";
import perceptronYaml from "@/walkthroughs/perceptron.yaml?raw";
import pnlMechanismYaml from "@/walkthroughs/pnl-mechanism.yaml?raw";
import pnlCompositionYaml from "@/walkthroughs/pnl-composition.yaml?raw";
import pnlProjectionsYaml from "@/walkthroughs/pnl-projections.yaml?raw";
import pnlMiniStroopYaml from "@/walkthroughs/pnl-mini-stroop.yaml?raw";
import pnlPretrainedStroopYaml from "@/walkthroughs/pnl-pretrained-stroop.yaml?raw";
import pnlConstructingCompositionsYaml from "@/walkthroughs/pnl-constructing-compositions.yaml?raw";
import pnlSimpleConfigurationsYaml from "@/walkthroughs/pnl-simple-configurations.yaml?raw";
import pnlElaborateConfigurationsYaml from "@/walkthroughs/pnl-elaborate-configurations.yaml?raw";
import pnlDynamicsOfExecutionYaml from "@/walkthroughs/pnl-dynamics-of-execution.yaml?raw";
import pnlControlYaml from "@/walkthroughs/pnl-control.yaml?raw";
import pnlParametersYaml from "@/walkthroughs/pnl-parameters.yaml?raw";
import pnlDisplayingAndLoggingYaml from "@/walkthroughs/pnl-displaying-and-logging.yaml?raw";
import pnlLearningYaml from "@/walkthroughs/pnl-learning.yaml?raw";
import pnlCustomizationYaml from "@/walkthroughs/pnl-customization.yaml?raw";
import demoYaml from "@/walkthroughs/demo.yaml?raw";
import runYaml from "@/walkthroughs/run.yaml?raw";
import semanticYaml from "@/walkthroughs/semantic.yaml?raw";
import stroopYaml from "@/walkthroughs/stroop.yaml?raw";
import tdYaml from "@/walkthroughs/td.yaml?raw";
import vectorsYaml from "@/walkthroughs/vectors.yaml?raw";
// PsyNeuView First Steps (#1310), parts 1–8.
import orientationWindowYaml from "@/walkthroughs/orientation-window.yaml?raw";
import orientationOpenYaml from "@/walkthroughs/orientation-open.yaml?raw";
import orientationEditingYaml from "@/walkthroughs/orientation-editing.yaml?raw";
import orientationSavingYaml from "@/walkthroughs/orientation-saving.yaml?raw";
import orientationPsyneulinkYaml from "@/walkthroughs/orientation-psyneulink.yaml?raw";
import orientationRunningYaml from "@/walkthroughs/orientation-running.yaml?raw";
import orientationSettingsYaml from "@/walkthroughs/orientation-settings.yaml?raw";
import orientationDevelopersYaml from "@/walkthroughs/orientation-developers.yaml?raw";

/** The slice of app state a `done` condition can see. */
export interface TourState {
  /** Node the learner currently has selected, as the model names it. */
  selectedNodeId: string | null;
  /** Every node currently in the model, as the model names them. */
  nodeIds: string[];
  /** Trials in the most recent completed run; 0 if the model hasn't run. */
  trialCount: number;
  /** Completed runs this session — the only way to tell a re-run apart. */
  runCount: number;
  /** Current parameter values, by node name then parameter name. */
  nodeParams: Record<string, Record<string, string>>;
  /**
   * The inputs the most recent run actually submitted, by node name: one
   * value per trial, a vector or one array per port (#330). Null until the
   * model has run.
   */
  lastRunInputs: Record<string, unknown[]> | null;
  /** Each node's function class ("Linear", "Logistic"), by node name. */
  nodeFunctions: Record<string, string>;
  /** The most recent completed training, or null if nothing has trained. */
  lastTraining: {
    epochs: number;
    finalLoss: number | null;
    targets: Record<string, number[][]>;
    inputs?: Record<string, number[][]>;
  } | null;
  /**
   * Whether an element with this `data-testid` is on screen right now (#1310).
   * The orientation walkthroughs teach the window itself, so "the Settings
   * panel is open" or "the Run tab is showing" are the facts their steps turn
   * on. Optional: a condition that needs it and has no answer is not met.
   */
  isVisible?: (testid: string) => boolean;
  /** The learner pressed the bar's Next button on the current step (#1310). */
  nextPressed?: boolean;
  /** The trace bar's current step, or null when no trace is active (#1310). */
  traceStep?: number | null;
  /** Path of the open model file, or null when none is open (#1310). */
  filePath?: string | null;
  /**
   * Each node's input port shapes, by node name, in port order (#9): a
   * two-unit mechanism with one port is `[[2]]`. Optional: a condition that
   * needs it and has no answer is not met.
   */
  nodeInputShapes?: Record<string, number[][]>;
  /**
   * Each node's vertical centre on the canvas, by node name, in the graph's
   * own coordinates (down is larger) (#704). Optional: a condition that needs
   * it and has no answer is not met.
   */
  nodeCentreY?: Record<string, number>;
  /**
   * Every projection's two ends, by node name (#9): `source` sends,
   * `target` receives. Optional: a condition that needs it and has no
   * answer is not met.
   */
  projectionEnds?: { source: string; target: string }[];
}

/**
 * Per-trial inputs, by node name. A one-unit node may be written as plain
 * numbers (`[2, 0, 0]`) rather than one-element vectors (`[[2], [0], [0]]`) —
 * the course notebooks write them that way.
 */
export type TrialInputs = Record<string, Array<number | number[]>>;

/** Conditions a step can finish on. */
export interface TourCondition {
  /**
   * Finished once this node (by model name) is the selection. A projection's
   * name works too (#45): selecting the arrow selects the projection.
   */
  selectedNode?: string;
  /** Finished once a node of this name exists at all — i.e. it was added. */
  nodeExists?: string;
  /** Finished once the model has run and produced at least this many trials. */
  trialsAtLeast?: number;
  /**
   * Finished once the model has been run this many times.
   *
   * Distinct from `trialsAtLeast`, which cannot express "run it again": the
   * second run of a model produces the same trial count as the first.
   */
  runsAtLeast?: number;
  /**
   * Finished once a node's (or a projection's) parameter holds this value.
   * Numbers compare numerically, and so do matrices written as JSON.
   */
  paramEquals?: { node: string; param: string; value: string };
  /**
   * Finished once the most recent run used exactly these per-trial inputs.
   *
   * Judged on a completed run rather than on the Run panel's cells: the cells
   * are the panel's own state, and a step about *driving* a model is only done
   * once the learner has run it with the inputs, not merely typed them (#50).
   */
  lastRunInputs?: TrialInputs;
  /** Finished once a node's function is this class (e.g. "Logistic"). */
  functionIs?: { node: string; type: string };
  /**
   * Finished once the most recent training used exactly these per-trial
   * targets for at least `epochsAtLeast` epochs (#47). Judged on the finished
   * training, like `lastRunInputs` on a finished run. `inputs`, when given,
   * must match too; a model that learns without targets (Hebbian, #48) is
   * checked on its inputs alone. At least one of the two must be named.
   */
  lastTraining?: { targets?: TrialInputs; inputs?: TrialInputs; epochsAtLeast?: number };
  /**
   * Finished once an element with this `data-testid` is on screen (#1310): a
   * panel the learner opened, a tab they switched to, a tag that appeared.
   */
  visible?: string;
  /** Finished once no element with this `data-testid` is on screen (#1310). */
  hidden?: string;
  /**
   * Finished when the learner presses **Next** in the bar (#1310). For a step
   * that only explains, where there is nothing to do. Use sparingly: a step
   * that can turn on an action should.
   */
  next?: true;
  /** Finished once the trace bar is on at least this step (0-based) (#1310). */
  traceStepAtLeast?: number;
  /**
   * Finished once the open model's file has this name (`orientation_edit.py`)
   * (#1310): a new model was started, or a particular file opened. By name
   * only, since the folder is the person's own.
   */
  fileNamed?: string;
  /**
   * Finished once a node's (single) input port has this shape (#9): the
   * notebook's `default_variable=[0, 0]` is a two-unit mechanism, `[2]`
   * here. Judged on the model as the app has parsed it, so an edit counts
   * only once it has reached the backend and come back.
   */
  inputShape?: { node: string; shape: number[] };
  /**
   * Finished once a projection runs from `sender` to `receiver` (#9), by
   * node name: the learner drew the arrow, or wrote it into the code. The
   * notebook's second `add_linear_processing_pathway` is this.
   */
  projectionExists?: { sender: string; receiver: string };
  /**
   * Finished once `node` sits above every one of `over` on the canvas (#704):
   * the convention that inputs are drawn at the bottom and outputs on top
   * (#212). Judged on where the nodes are drawn, however they got there: a
   * drag, a placement, or Custom ▾ ▸ Rearrange from the automatic style….
   */
  above?: { node: string; over: string[] };
}

/** What the CI driver does to play the learner's part. The app ignores it. */
export interface TourAction {
  /** Click this node on the canvas, or this projection's arrow (#45). */
  selectNode?: string;
  /** Click this PsyNeuLink type in the Components palette. */
  addFromPalette?: string;
  /** Open the Execution tab and run the model. */
  runModel?: boolean;
  /** Start a new model with this name, via Open ▾ → + New Model…. */
  newModel?: string;
  /** Open this model from the Open menu, by its menu title. */
  openModel?: string;
  /**
   * Select a node (or a projection, #45) and set one of its parameters in the
   * Inspector. For a projection, the row under "Projection Parameters".
   */
  setParameter?: { node: string; param: string; value: string };
  /** Fill each named node's trials in the Run panel, via its Paste CSV box. */
  setTrialInputs?: TrialInputs;
  /** Select a node and switch its function class in the Inspector. */
  setFunction?: { node: string; type: string };
  /** Fill the Learning section's inputs and targets, set epochs, and train. */
  train?: { inputs: TrialInputs; targets: TrialInputs; epochs: number };
  /**
   * Choose a set the model declares (#1216) from the Run or Learn tab's
   * "From" menu. With `tab: learn` it also starts learning; with `tab: run`,
   * add `runModel: true` to run it.
   */
  pickSet?: { tab: "run" | "learn"; name: string };
  /** Click the element with this `data-testid` (#1310). */
  click?: string;
  /** Press the bar's Next button (#1310). */
  next?: true;
  /** Press a key, by its Playwright name ("Escape") (#1310). */
  pressKey?: string;
  /** Click the toolbar's Undo / Redo (#1310). */
  undo?: true;
  redo?: true;
  /**
   * Replace the first occurrence of `find` in the code editor with `replace`
   * (#1310). Combine with `pickSet` / `runModel` to run the edited model (#49).
   */
  replaceInCode?: { find: string; replace: string };
  /**
   * Select a node and set its input port's shape in the Inspector's Inputs
   * row (#9): `[2]` gives a one-port mechanism two units.
   */
  setInputShape?: { node: string; shape: number[] };
  /**
   * Join two nodes with a new MappingProjection (#9), the way the app's
   * default floating ports allow (#311): drag MappingProjection from the
   * Components palette onto the receiver, then click the sender.
   */
  connect?: { sender: string; receiver: string };
  /**
   * Select a node and rename it in the Inspector's header (#9): double-click
   * the name, type the new one, press Enter. Changes the node's `name=`.
   */
  renameNode?: { node: string; name: string };
}

/** One trial's value as a vector, whichever way the walkthrough wrote it. */
function asVector(trial: number | number[]): number[] {
  return Array.isArray(trial) ? trial : [trial];
}

/**
 * What a step points at.
 *
 * A walkthrough that can only ring canvas nodes can only teach *looking*.
 * Teaching someone to **build** means pointing at the palette too — which is
 * why this is a shape rather than a bare node name, and why the overlay
 * positions itself against the window instead of the canvas pane (the palette
 * is a sibling of the canvas, not inside it).
 *
 * `testid` keeps walkthroughs off raw CSS selectors: a test id is a contract
 * the app already maintains, whereas a selector would couple a walkthrough to
 * markup that is free to change.
 */
export interface TourAnchor {
  /** Model name of a canvas node. */
  node?: string;
  /** `data-testid` of any element in the app. */
  testid?: string;
}

export interface TourStep {
  id: string;
  anchor: TourAnchor;
  instruct: string;
  /**
   * The step's caption: one short spoken line (#1310). Shown under the
   * instruction, always; read aloud when narration is on. Absent, the
   * instruction itself is what narration reads.
   */
  say?: string;
  /**
   * The caption as the recorded narration should say it (#1407): the same
   * words, with eSpeak phonemes in `[[ ]]` where a recording needs a stress
   * or sound changed, e.g. "where the model has [[ bˈɪn ]]". Only the
   * recording script reads it; the screen and live voices use `say`.
   */
  say_phonemes?: string;
  /**
   * Glide the pointer to the anchor before showing the instruction (#1310),
   * for a step whose point is "look here". The ring is drawn either way.
   */
  pointer?: boolean;
  /**
   * The `data-testid` of the button that opens the menu this step's anchor is
   * in (#170): `within: open-menu` for an item in the File menu. Whenever the
   * menu is closed (a click elsewhere, Escape), the walkthrough opens it
   * again, so the ring has something to go round. The button must say
   * whether its menu is open with `aria-expanded`.
   *
   * For an item in a submenu, the buttons from the outside in (#712):
   * `within: [open-menu, file-menu-open]` for a catalog in File ▸ Open. The
   * walkthrough opens the outermost closed one first, then the next.
   */
  within?: string | string[];
  done: TourCondition;
  /**
   * The model this step teaches opening (#172): a catalog label as the Open
   * menu shows it, or `new model` for Open ▸ New Model…. Opening it is then
   * part of the tutorial, not leaving it, and the step is done only once that
   * model is open. The app reads this, never `act`, which is the test
   * driver's; a unit test keeps the two in step.
   */
  opens?: string;
  /**
   * With `opens: new model`, what the New Model prompt starts from while this
   * step shows (#704): a blank model (the default), or `pathway`, the
   * two-node input_node → output_node starter a walkthrough is written around.
   */
  starter?: "blank" | "pathway";
  act?: TourAction;
}

/** `opens: new model`: the step teaches Open ▸ New Model…. */
export const OPENS_NEW_MODEL = "new model";

/** The graph view a walkthrough was written for (#428): what the view menu shows. */
export const WALKTHROUGH_VIEWS = ["nested", "flattened", "pytorch"] as const;
export type WalkthroughView = (typeof WALKTHROUGH_VIEWS)[number];
/** How a walkthrough wants one of its model's compositions drawn in the nested view. */
export type WalkthroughFold = "folded" | "open";

export interface Walkthrough {
  id: string;
  title: string;
  /**
   * Open-menu title of the model the walkthrough runs against.
   *
   * Omitted when the walkthrough *builds* its model rather than opening one —
   * which is the case #1180 actually cares about.
   */
  model?: string;
  /**
   * The course lesson this walkthrough teaches, numbered the way the course
   * numbers its notebooks ("0.3" is 0_primer/3_perceptron_and_xor). Absent for
   * the general walkthroughs that teach the app itself.
   */
  course?: string;
  /**
   * Its place in **PsyNeuView First Steps**, the new-user orientation
   * (#1310): 1 for the first part, and so on. Absent for every other
   * walkthrough.
   */
  orientation?: number;
  /**
   * Its place in **PsyNeuLink Tutorials** (#9), the walkthroughs that follow
   * PsyNeuLink's own Tutorial notebook and Basics and Primer: 1 for the first
   * lesson, and so on. Absent for every other walkthrough.
   */
  psyneulink?: number;
  /** The docs pages the walkthrough relies on, as paths under `docs/` (#1310). */
  docs?: string[];
  /**
   * Turn developer mode on while the walkthrough runs, and put it back as it
   * was afterwards (#1318). For the developer track only.
   */
  developerMode?: boolean;
  /** About how long it takes, in minutes, for the menu (#1310). */
  minutes?: number;
  /**
   * False while its captions wait for review before they are recorded: the
   * computer's voice reads them, and they aren't in the list of clips to make.
   */
  recorded?: boolean;
  /**
   * The view the walkthrough was written for (#428). Starting it switches the
   * graph to this view before step 1, and the learner's own comes back after.
   * Every shipped walkthrough declares one (a unit test checks).
   */
  view?: WalkthroughView;
  /**
   * Compositions to fold or open, by name, when the steps need one a certain
   * way in the nested view (#428). Others keep the nested view's default (#395).
   */
  compositions?: Record<string, WalkthroughFold>;
  /**
   * `shown` for a walkthrough about learning (#527): the graph starts with a
   * model's learning parts hidden, as show_graph does, and these steps point
   * at them. Starting it shows them; the learner's choice comes back after.
   */
  learning?: "shown";
  steps: TourStep[];
}

/**
 * Node ids pick up a session-counter suffix once several models have loaded in
 * one run ("color_hidden-7"). Match the name or name + "-<n>", never a bare
 * prefix — that would also match "color_hidden_extra", and is the mistake the
 * e2e helpers were consolidated to stop repeating.
 */
export function matchesNodeName(nodeId: string | null | undefined, name: string): boolean {
  if (!nodeId) return false;
  return nodeId === name || nodeId.startsWith(`${name}-`);
}

/**
 * Whether a step's condition is satisfied.
 *
 * An empty or unrecognised condition is **never** satisfied. A walkthrough
 * that silently auto-advances because of a typo in a verb would be worse than
 * one that visibly sticks.
 */
export function isDone(condition: TourCondition, state: TourState): boolean {
  if (condition.selectedNode !== undefined) {
    return matchesNodeName(state.selectedNodeId, condition.selectedNode);
  }
  if (condition.nodeExists !== undefined) {
    const name = condition.nodeExists;
    return state.nodeIds.some((id) => matchesNodeName(id, name));
  }
  if (condition.trialsAtLeast !== undefined) {
    return state.trialCount >= condition.trialsAtLeast;
  }
  if (condition.runsAtLeast !== undefined) {
    return state.runCount >= condition.runsAtLeast;
  }
  if (condition.paramEquals !== undefined) {
    const { node, param, value } = condition.paramEquals;
    const owner = Object.keys(state.nodeParams).find((id) => matchesNodeName(id, node));
    if (!owner) return false;
    const actual = state.nodeParams[owner]?.[param];
    // Compared numerically when both sides are numbers, so "2.5" satisfies a
    // step asking for 2.50 — the learner typed the right thing either way.
    const a = Number(actual);
    const b = Number(value);
    if (Number.isFinite(a) && Number.isFinite(b)) return a === b;
    // A matrix likewise: "[[10, 4], [2, 5]]" satisfies "[[10,4],[2,5]]" (#45).
    const am = parseMatrix(actual);
    const bm = parseMatrix(value);
    if (am !== null && bm !== null) return sameNumbers(am, bm);
    return actual === value;
  }
  if (condition.functionIs !== undefined) {
    const { node, type } = condition.functionIs;
    const owner = Object.keys(state.nodeFunctions).find((id) => matchesNodeName(id, node));
    return owner !== undefined && state.nodeFunctions[owner] === type;
  }
  if (condition.lastTraining !== undefined) {
    const trained = state.lastTraining;
    if (!trained) return false;
    const { targets, inputs, epochsAtLeast } = condition.lastTraining;
    if (targets === undefined && inputs === undefined) return false;
    if (epochsAtLeast !== undefined && trained.epochs < epochsAtLeast) return false;
    if (targets !== undefined && !sameTrials(targets, trained.targets)) return false;
    if (inputs !== undefined && !sameTrials(inputs, trained.inputs ?? {})) return false;
    return true;
  }
  if (condition.lastRunInputs !== undefined) {
    const ran = state.lastRunInputs;
    if (!ran) return false;
    return sameTrials(condition.lastRunInputs, ran);
  }
  if (condition.visible !== undefined) {
    return state.isVisible?.(condition.visible) ?? false;
  }
  if (condition.hidden !== undefined) {
    if (!state.isVisible) return false;
    return !state.isVisible(condition.hidden);
  }
  if (condition.next !== undefined) {
    return condition.next === true && state.nextPressed === true;
  }
  if (condition.traceStepAtLeast !== undefined) {
    const at = state.traceStep;
    return typeof at === "number" && at >= condition.traceStepAtLeast;
  }
  if (condition.fileNamed !== undefined) {
    const path = state.filePath;
    if (!path) return false;
    return path.split("/").pop() === condition.fileNamed;
  }
  if (condition.inputShape !== undefined) {
    const { node, shape } = condition.inputShape;
    const shapes = state.nodeInputShapes;
    if (!shapes) return false;
    const owner = Object.keys(shapes).find((id) => matchesNodeName(id, node));
    if (!owner) return false;
    // One input port, of exactly that shape. A mechanism with several ports
    // has its shape under one element of input_shapes=[…], which the
    // Inspector doesn't edit yet, so it isn't judged here either.
    const ports = shapes[owner];
    return ports.length === 1 && sameNumbers(ports[0], shape);
  }
  if (condition.projectionExists !== undefined) {
    const { sender, receiver } = condition.projectionExists;
    return (state.projectionEnds ?? []).some(
      (e) => matchesNodeName(e.source, sender) && matchesNodeName(e.target, receiver),
    );
  }
  if (condition.above !== undefined) {
    const { node, over } = condition.above;
    const ys = state.nodeCentreY ?? {};
    const yOf = (name: string) => {
      const id = Object.keys(ys).find((k) => matchesNodeName(k, name));
      return id === undefined ? undefined : ys[id];
    };
    const top = yOf(node);
    if (top === undefined || over.length === 0) return false;
    return over.every((name) => {
      const y = yOf(name);
      return y !== undefined && top < y;
    });
  }
  return false;
}

/** A list or matrix of numbers written as JSON ("[[1, 4], [2, 5]]"), or null. */
function parseMatrix(text: string | undefined): unknown[] | null {
  if (typeof text !== "string" || !text.trim().startsWith("[")) return null;
  try {
    const v = JSON.parse(text);
    return Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

/** Same shape, same numbers, all the way down. */
function sameNumbers(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((x, i) => sameNumbers(x, b[i]));
  }
  return typeof a === "number" && typeof b === "number" && a === b;
}

/** Whether a condition is judged on what is on screen, and so needs re-checking as the DOM changes. */
export function watchesDom(condition: TourCondition): boolean {
  return condition.visible !== undefined || condition.hidden !== undefined;
}

/**
 * Whether per-trial values match what was actually submitted, node by node.
 * An empty spec never matches: a typo must not auto-advance.
 */
/** Every number in a trial's value, in order: `[[0, 1], [1]]` gives [0, 1, 1]. */
function flatTrial(value: unknown): unknown[] {
  return Array.isArray(value) ? value.flatMap(flatTrial) : [value];
}

function sameTrials(wanted: TrialInputs, actual: Record<string, unknown[]>): boolean {
  const entries = Object.entries(wanted);
  if (entries.length === 0) return false;
  return entries.every(([node, trials]) => {
    const owner = Object.keys(actual).find((id) => matchesNodeName(id, node));
    if (!owner) return false;
    const got = actual[owner];
    if (got.length !== trials.length) return false;
    return trials.every((trial, t) => {
      const want = asVector(trial);
      const row = got[t] === undefined ? [] : flatTrial(got[t]);
      return want.length === row.length && want.every((v, i) => v === row[i]);
    });
  });
}

/** Parse a walkthrough, failing loudly rather than half-working. */
export function parseWalkthrough(text: string): Walkthrough {
  const raw = yaml.load(text) as Partial<Walkthrough> | undefined;
  if (!raw || typeof raw !== "object") throw new Error("walkthrough: not a mapping");
  const { id, title, model, course, orientation, psyneulink, docs, developerMode, minutes, recorded, view, compositions, learning, steps } = raw;
  if (!id || !title) throw new Error("walkthrough: needs id and title");
  if (!Array.isArray(steps) || steps.length === 0) throw new Error("walkthrough: needs steps");
  steps.forEach((step, i) => {
    if (!step.id || !step.anchor || !step.instruct) {
      throw new Error(`walkthrough: step ${i} needs id, anchor and instruct`);
    }
    if (!step.anchor.node && !step.anchor.testid) {
      throw new Error(`walkthrough: step "${step.id}" anchor needs a node or a testid`);
    }
    if (!step.done || typeof step.done !== "object") {
      throw new Error(`walkthrough: step "${step.id}" needs a done condition`);
    }
    if (step.say !== undefined && typeof step.say !== "string") {
      throw new Error(`walkthrough: step "${step.id}" say must be text`);
    }
    // #409: a key is named as {key:<shortcut id>} in the instruction only.
    // Narration reads fixed, recorded lines, so the caption is written out and
    // must exist: without one, narration would read the instruction, token
    // and all.
    if (/\{key:/.test(step.instruct) && step.say === undefined) {
      throw new Error(`walkthrough: step "${step.id}" names a {key:…} in its instruction, so needs its own say`);
    }
    if (step.say !== undefined && /\{key:/.test(step.say)) {
      throw new Error(`walkthrough: step "${step.id}" say can't name a {key:…}; narration reads it as written`);
    }
    if (step.say_phonemes !== undefined && (typeof step.say_phonemes !== "string" || step.say === undefined)) {
      throw new Error(`walkthrough: step "${step.id}" say_phonemes must be text, and needs a say`);
    }
    if (step.pointer !== undefined && typeof step.pointer !== "boolean") {
      throw new Error(`walkthrough: step "${step.id}" pointer must be true or false`);
    }
    if (step.opens !== undefined && (typeof step.opens !== "string" || !step.opens.trim())) {
      throw new Error(`walkthrough: step "${step.id}" opens must be a model's label, or "${OPENS_NEW_MODEL}"`);
    }
    if (step.starter !== undefined && (!["blank", "pathway"].includes(step.starter) || step.opens !== OPENS_NEW_MODEL)) {
      throw new Error(`walkthrough: step "${step.id}" starter must be blank or pathway, on a step that opens "${OPENS_NEW_MODEL}"`);
    }
    const withinOk =
      typeof step.within === "string" ||
      (Array.isArray(step.within) && step.within.length > 0 && step.within.every((w) => typeof w === "string"));
    if (step.within !== undefined && (!withinOk || !step.anchor.testid)) {
      throw new Error(`walkthrough: step "${step.id}" within must be a testid or a list of them, and needs a testid anchor`);
    }
  });
  if (course !== undefined && !/^\d+\.\d+$/.test(String(course))) {
    throw new Error(`walkthrough "${id}": course must look like "0.3", got ${JSON.stringify(course)}`);
  }
  if (orientation !== undefined && (!Number.isInteger(orientation) || orientation < 1)) {
    throw new Error(`walkthrough "${id}": orientation must be a whole number from 1, got ${JSON.stringify(orientation)}`);
  }
  if (psyneulink !== undefined && (!Number.isInteger(psyneulink) || psyneulink < 1)) {
    throw new Error(`walkthrough "${id}": psyneulink must be a whole number from 1, got ${JSON.stringify(psyneulink)}`);
  }
  if ([course, orientation, psyneulink].filter((x) => x !== undefined).length > 1) {
    throw new Error(`walkthrough "${id}": belongs to one section only (course, orientation or psyneulink)`);
  }
  const docList =
    docs === undefined ? undefined : (Array.isArray(docs) ? docs : [docs]).map((d) => String(d));
  if (docList?.some((d) => !/^[\w./-]+\.md$/.test(d))) {
    throw new Error(`walkthrough "${id}": docs must be paths under docs/, like where-things-live.md`);
  }
  if (developerMode !== undefined && typeof developerMode !== "boolean") {
    throw new Error(`walkthrough "${id}": developerMode must be true or false`);
  }
  if (minutes !== undefined && (typeof minutes !== "number" || minutes <= 0)) {
    throw new Error(`walkthrough "${id}": minutes must be a number`);
  }
  if (recorded !== undefined && recorded !== false) {
    throw new Error(`walkthrough "${id}": recorded is only ever false, while its captions wait to be recorded`);
  }
  if (view !== undefined && !(WALKTHROUGH_VIEWS as readonly unknown[]).includes(view)) {
    throw new Error(`walkthrough "${id}": view must be one of ${WALKTHROUGH_VIEWS.join(", ")}, got ${JSON.stringify(view)}`);
  }
  if (learning !== undefined && learning !== "shown") {
    throw new Error(`walkthrough "${id}": learning must be shown, got ${JSON.stringify(learning)}`);
  }
  if (compositions !== undefined) {
    if (!compositions || typeof compositions !== "object" || Array.isArray(compositions)) {
      throw new Error(`walkthrough "${id}": compositions must map a composition's name to folded or open`);
    }
    for (const [name, fold] of Object.entries(compositions)) {
      if (fold !== "folded" && fold !== "open") {
        throw new Error(`walkthrough "${id}": composition "${name}" must be folded or open, got ${JSON.stringify(fold)}`);
      }
    }
    if (view !== "nested") {
      throw new Error(`walkthrough "${id}": compositions fold only in the nested view, so it needs view: nested`);
    }
  }
  return {
    id,
    title,
    model,
    course: course === undefined ? undefined : String(course),
    orientation,
    psyneulink,
    docs: docList,
    developerMode,
    minutes,
    recorded,
    view,
    compositions,
    learning,
    steps,
  };
}

/**
 * Every walkthrough the app ships, by id. `?tour=<id>` picks one.
 *
 * Parsed at module load deliberately: a malformed walkthrough should break
 * loudly at startup, not halfway through teaching someone.
 */
export const WALKTHROUGHS: Record<string, Walkthrough> = {
  demo: parseWalkthrough(demoYaml),
  build: parseWalkthrough(buildYaml),
  run: parseWalkthrough(runYaml),
  ddm: parseWalkthrough(ddmYaml),
  stroop: parseWalkthrough(stroopYaml),
  dynamics: parseWalkthrough(dynamicsYaml),
  scheduling: parseWalkthrough(schedulingYaml),
  logistic: parseWalkthrough(logisticYaml),
  perceptron: parseWalkthrough(perceptronYaml),
  memory: parseWalkthrough(memoryYaml),
  semantic: parseWalkthrough(semanticYaml),
  conflict: parseWalkthrough(conflictYaml),
  ego: parseWalkthrough(egoYaml),
  iscci: parseWalkthrough(iscciYaml),
  hebbian: parseWalkthrough(hebbianYaml),
  td: parseWalkthrough(tdYaml),
  vectors: parseWalkthrough(vectorsYaml),
  hopfield: parseWalkthrough(hopfieldYaml),
  "pnl-mechanism": parseWalkthrough(pnlMechanismYaml),
  "pnl-composition": parseWalkthrough(pnlCompositionYaml),
  "pnl-projections": parseWalkthrough(pnlProjectionsYaml),
  "pnl-mini-stroop": parseWalkthrough(pnlMiniStroopYaml),
  "pnl-pretrained-stroop": parseWalkthrough(pnlPretrainedStroopYaml),
  "pnl-constructing-compositions": parseWalkthrough(pnlConstructingCompositionsYaml),
  "pnl-simple-configurations": parseWalkthrough(pnlSimpleConfigurationsYaml),
  "pnl-elaborate-configurations": parseWalkthrough(pnlElaborateConfigurationsYaml),
  "pnl-dynamics-of-execution": parseWalkthrough(pnlDynamicsOfExecutionYaml),
  "pnl-control": parseWalkthrough(pnlControlYaml),
  "pnl-parameters": parseWalkthrough(pnlParametersYaml),
  "pnl-displaying-and-logging": parseWalkthrough(pnlDisplayingAndLoggingYaml),
  "pnl-learning": parseWalkthrough(pnlLearningYaml),
  "pnl-customization": parseWalkthrough(pnlCustomizationYaml),
  "orientation-window": parseWalkthrough(orientationWindowYaml),
  "orientation-open": parseWalkthrough(orientationOpenYaml),
  "orientation-editing": parseWalkthrough(orientationEditingYaml),
  "orientation-saving": parseWalkthrough(orientationSavingYaml),
  "orientation-psyneulink": parseWalkthrough(orientationPsyneulinkYaml),
  "orientation-running": parseWalkthrough(orientationRunningYaml),
  "orientation-settings": parseWalkthrough(orientationSettingsYaml),
  "orientation-developers": parseWalkthrough(orientationDevelopersYaml),
};

/** Sort key for a course lesson: "1.3" before "2.1", "0.10" after "0.9". */
function lessonKey(lesson: string): [number, number] {
  const [module, n] = lesson.split(".").map(Number);
  return [module, n];
}

/**
 * The Tutorials menu's sections: the general walkthroughs in the order they
 * were written, then the course's in the course's own order. A flat list in
 * registration order put Dynamics (1.3) above Logistic (0.2) and gave no sign
 * which rows were course lessons.
 */
export const ORIENTATION_GROUP = "PsyNeuView First Steps";
export const PSYNEULINK_GROUP = "PsyNeuLink Tutorials";

export interface MenuGroup {
  /** Stable, for the test id `walkthrough-group-<id>`. */
  id: "orientation" | "general" | "psyneulink" | "course";
  title: string;
  walkthroughs: Walkthrough[];
}

export function menuGroups(all: Walkthrough[] = Object.values(WALKTHROUGHS)): MenuGroup[] {
  // The orientation first (#1310): it is what a new user should meet before
  // anything else, in its own numbered order.
  const orientation = all
    .filter((w) => w.orientation !== undefined)
    .sort((a, b) => a.orientation! - b.orientation!);
  const general = all.filter((w) => !w.course && w.orientation === undefined && w.psyneulink === undefined);
  // #9: PsyNeuLink's own tutorials, in lesson order, between the app's own
  // walkthroughs and the course.
  const psyneulink = all
    .filter((w) => w.psyneulink !== undefined)
    .sort((a, b) => a.psyneulink! - b.psyneulink!);
  const course = all
    .filter((w) => w.course)
    .sort((a, b) => {
      const [am, an] = lessonKey(a.course!);
      const [bm, bn] = lessonKey(b.course!);
      return am - bm || an - bn;
    });
  return [
    { id: "orientation" as const, title: ORIENTATION_GROUP, walkthroughs: orientation },
    { id: "general" as const, title: "Getting started", walkthroughs: general },
    { id: "psyneulink" as const, title: PSYNEULINK_GROUP, walkthroughs: psyneulink },
    { id: "course" as const, title: "Cognitive Neuroscience Course", walkthroughs: course },
  ].filter((g) => g.walkthroughs.length > 0);
}

/** The orientation's parts in order; the first is what the first-launch offer starts. */
export function orientationWalkthroughs(all: Walkthrough[] = Object.values(WALKTHROUGHS)): Walkthrough[] {
  return menuGroups(all).find((g) => g.id === "orientation")?.walkthroughs ?? [];
}

export function getWalkthrough(id: string | null): Walkthrough | null {
  if (!id) return null;
  return WALKTHROUGHS[id] ?? null;
}
