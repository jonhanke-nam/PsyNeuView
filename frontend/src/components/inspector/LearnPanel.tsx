/**
 * Learn panel — configure training inputs/targets, run learning as an async
 * job, and watch per-epoch loss stream in live (#534 L1 / #536 L3).
 *
 * Two kinds of model train here (#997): an AutodiffComposition under PyTorch,
 * which reports a loss, and a plain Composition with learning pathways or
 * learning mechanisms under Python, which reports the TD prediction error,
 * the error at its target, or — learning without a target (Hebbian) — the
 * weight change. Which a composition is comes from introspection
 * (`learningProfile`), and the chart and numbers are labelled by the metric.
 *
 * Jobs run through the backend job layer (#535): POST /api/jobs submits,
 * SSE on /api/jobs/{id}/events streams progress, DELETE cancels. The panel
 * is deliberately self-contained (no RunPanel/modelStore edits) so it can
 * land while several in-flight PRs hold those files; the Run|Learn mode
 * merge into RunPanel is follow-up work on #534.
 */

import { cantFinish, notStarted, RunSign, trialsOf, useNeverFinishes, whyNeverFinishes } from "./scheduling/NeverFinishes";
import { EmptyModelNotice, useEmptyModel } from "@/components/common/EmptyModel";
import { ErrorDetailsToggle } from "@/components/common/ErrorDetailsToggle";
import { canAddLearningToComposition, openAddLearningForComposition } from "@/utils/learningPathway";
import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import Plot from "react-plotly.js";
import { useModelStore, selectExecPath } from "@/stores/modelStore";
import { useLearnResults } from "@/stores/learnResultsStore";
import { cellsFromSet, preloadable, setsFor } from "@/utils/inputSets";
import { useTrialSetRequest, type ParsedTrials, type TrialSetNode, type TrialsPayload } from "@/utils/trialSets";
import { TrialSetBar, TrialSetHint, TYPED } from "./TrialSetBar";
import { portElementLabels, resolveInputLabels, resolveOutputLabels } from "@/utils/labels";
import { flatTrial, gridPortSizes, trialForPorts } from "@/utils/learnPorts";
import { record as recordActivity } from "@/utils/activityLog";
import type { ExecutionModeInfo, LabelsDicts, LearnMetric } from "@/types/model";
import { checkLabel, nodePortLabels, portLabels, type PortLabel } from "@/utils/pnlLabels";
import { useT } from "@/i18n/language";
import { formatMetricValue, isLearnable, learnGridNodes, learnMetric } from "@/utils/learnPlan";
import { PnlCallLine } from "./PnlCallLine";
import { TrainedWeightsLine } from "./TrainedWeightsLine";
import { learnStoppedText } from "@/utils/timeLimits";
import { useExecutionNotice } from "@/stores/executionNoticeStore";
import { learnSettingsVersion, useTrainedWeights, type WeightsStatus } from "@/stores/trainedWeightsStore";
import { Button } from "@/components/common/Button";
import { paletteColor } from "@/utils/paletteColor";
import { chartFileName, chartLayout, epochCsv, exportFigure, seriesColorToken } from "@/utils/chartSeries";
import { ChartExportMenu } from "./ChartExportMenu";
import { CHART_TITLE_STYLE } from "./RunChartPlot";
import { KEEP_TRAININGS, LearnCharts, trainingLabel, useLearnHistory } from "./LearnCharts";
import { changedInputs, useInputVersions, versionOf, type ComputedFrom } from "@/stores/computedFrom";
import { CHECK_DELAY_MS } from "@/stores/runStaleness";
import { cachedSourceHash } from "@/utils/sourceHash";
import { askInstallModes } from "@/utils/installModes";
import { OutOfDateNote } from "@/components/common/OutOfDateNote";
import { learnModeFor, useExecutionMode } from "@/stores/executionModeStore";
import { learnBlocked, NO_LEARN, runBlocksLearn, useLearnControl } from "@/stores/learnControlStore";
import { useRunActivity } from "@/stores/runActivityStore";
import { useShortcutKeys } from "@/shortcuts/useAppShortcuts";
import { useOutOfDate } from "@/stores/outOfDateStore";

interface PortInfo {
  name: string;
  shape: number[];
  element_names?: string[] | null;
}

interface LearnNodeInfo {
  name: string;
  varName: string;
  shape: number[];
  ports: PortInfo[];
  // Elements per port the grid edits: every input port of a multi-port
  // input node, else the first port (#358).
  sizes: number[];
  /** PsyNeuLink's labels for whole port values (#459). */
  labelsDicts?: LabelsDicts;
}

/**
 * The PsyNeuLink labels each of a node's grid ports offers (#459): input
 * labels for a training input, and for a target the output labels of the
 * node that feeds the TARGET (its primary output port), as PsyNeuLink's
 * `learn()` documents them.
 */
function gridLabels(node: LearnNodeInfo, kind: "input" | "output"): PortLabel[][] {
  if (kind === "output") return [portLabels(node.labelsDicts, "output", 0)];
  return nodePortLabels(node.labelsDicts, "input", node.sizes.length);
}

/** Where a chosen label is kept: node, trial and port. */
const choiceKey = (varName: string, trial: number, port: number) => `${varName}|${trial}|${port}`;

/** How many boxes a trial of this node has, across its ports. */
const gridWidth = (node: LearnNodeInfo) => node.sizes.reduce((a, b) => a + b, 0);

/** A declared set with each multi-port trial laid out one box per element. */
// Learn sets hold numbers only (the backend offers no label-written one, #539).
function flatSet(values: Record<string, Array<number[] | string>>): Record<string, number[][]> {
  return Object.fromEntries(
    Object.entries(values).map(([k, rows]) => [k, (rows as unknown[]).map((r) => flatTrial(r) as number[])]),
  );
}

interface ProgressEvent {
  epoch: number;
  epochs: number;
  loss: number | null;   // the metric's value, whatever the metric (#997)
  metric?: string;       // its id; absent from older backends (= loss)
  outputs?: unknown[];   // #615 C: the epoch's outputs per trial, for a small training
}

interface JobResult {
  finalLoss: number | null;
  epochLosses: number[];
  // #683: the training diverged — its loss became infinite ("inf") or stopped
  // being a number ("nan") at this epoch. Its weights were not kept.
  diverged?: { epoch: number | null; value: "inf" | "nan" } | null;
  /** #882: stopped (Stop learning, or its time limit) after some epochs; their weights are kept. */
  stopped?: { epochsFinished: number; epochs: number; reason: "stopped" | "time"; limit?: number } | null;
  epochs: number;
  learningRate: number | null;
  numTrials: number;
  results: number[][][];
  executionMode?: string;         // backend that actually trained (#765)
  executionModeReason?: string | null;  // set only when it differs from the request
  pnlCall?: string;               // the concrete PsyNeuLink call (#766)
  metric?: LearnMetric;           // what epochLosses/finalLoss measure (#997)
  warnings?: string[];
  // #357: seconds each trial took, each trial's mean over the epochs, aligned
  // with `results`. Empty when the mode runs trials in compiled code.
  trial_seconds?: number[];
  // #672: which weights the model uses now that this Learn is done.
  weights?: WeightsStatus;
}

// "diverged" (#683): the job finished, but its loss became NaN or infinite.
type JobPhase = "idle" | "submitting" | "running" | "done" | "diverged" | "error" | "canceled";

function isValidCell(s: string): boolean {
  const t = s.trim();
  if (t === "") return false;
  return Number.isFinite(Number(t));
}

function elementLabels(
  node: LearnNodeInfo,
  kind: "input" | "output",
  modelLabels: Parameters<typeof resolveInputLabels>[0],
): string[] {
  const size = node.shape[0] || 1;
  const portName = node.ports[0]?.name;
  const resolved = portName
    ? kind === "input"
      ? resolveInputLabels(modelLabels, node.name, portName, node.ports)
      : resolveOutputLabels(modelLabels, node.name, portName, node.ports)
    : null;
  if (resolved && resolved.length === size) return resolved;
  return Array.from({ length: size }, (_, i) => `[${i}]`);
}

function defaultCells(size: number, numTrials: number): string[][] {
  return Array.from({ length: numTrials }, (_, t) =>
    Array.from({ length: size }, (_, i) => (i === t % size ? "1" : "0")),
  );
}

export function LearnPanel() {
  const spell = useT();
  const filePath = useModelStore((s) => s.filePath);
  const emptyModel = useEmptyModel(); // #704: a model with no nodes yet
  // #1029: run what the user is looking at. While the buffer has unsaved
  // edits this is the preview file, not the model on disk.
  const execPath = useModelStore(selectExecPath);
  const compositionNames = useModelStore((s) => s.compositionNames);
  // Training sets the model declares itself (#1216); "" = the placeholder grids.
  const inputSets = useModelStore((s) => s.inputSets);
  const [trainingSetName, setTrainingSetName] = useState("");
  // #673: as in the Run tab, a same-file reload keeps the set chosen, or the
  // typed trials; a set just written is shown once the code is re-read.
  const trainingSetNameRef = useRef("");
  trainingSetNameRef.current = trainingSetName;
  const pendingSetRef = useRef<string | null>(null);
  const gridFileRef = useRef<string | null>(null);
  // The learner's own trials, kept across a reload; not a set or the placeholders.
  const typedRef = useRef(false);
  const markTyped = useCallback(() => {
    typedRef.current = true;
    setTrainingSetName(TYPED);
  }, []);
  const compositionMeta = useModelStore((s) => s.compositionMeta);
  const activeComposition = useModelStore((s) => s.activeComposition);
  const storeNodes = useModelStore((s) => s.nodes);
  const modelLabels = useModelStore((s) => s.modelLabels);

  // #997: learnability is per composition — autodiff trains under PyTorch, a
  // Composition with learning pathways under Python.
  const learnableComps = useMemo(
    () => compositionNames.filter((n) => isLearnable(compositionMeta[n])),
    [compositionNames, compositionMeta],
  );

  const [compositionName, setCompositionName] = useState<string | null>(null);
  const [inputNodes, setInputNodes] = useState<LearnNodeInfo[]>([]);
  const [targetNodes, setTargetNodes] = useState<LearnNodeInfo[]>([]);
  const [numTrials, setNumTrials] = useState(3);
  // What the current training was submitted with; published on completion.
  const submittedTargetsRef = useRef<Record<string, number[][]>>({});
  // #674: what the submitted Learn was computed from.
  const submittedFromRef = useRef<ComputedFrom | null>(null);
  const submittedInputsRef = useRef<Record<string, number[][]>>({});
  const recordLearn = useLearnResults((s) => s.record);
  // varName -> trials[] -> elements[] of raw strings (invalid edits survive
  // and get flagged per-cell, mirroring the Run panel's approach, #461).
  const [inputCells, setInputCells] = useState<Record<string, string[][]>>({});
  const [targetCells, setTargetCells] = useState<Record<string, string[][]>>({});
  const cellsRef = useRef({ inputs: inputCells, targets: targetCells });
  cellsRef.current = { inputs: inputCells, targets: targetCells };
  // PsyNeuLink labels chosen for a port of a trial (#459), keyed by
  // choiceKey. The label also fills the port's boxes with its numbers, which
  // stay read-only while it is chosen.
  const [inputChoices, setInputChoices] = useState<Record<string, string>>({});
  const [targetChoices, setTargetChoices] = useState<Record<string, string>>({});
  const [epochs, setEpochs] = useState(20);
  // Empty = the model's own learning rate, as the field's tooltip promises.
  // This used to start at "0.05", which silently overrode every model's rate:
  // the course's logic-gate network (learning_rate=10) trained 200x slower
  // and barely learned AND; EGO and simple_stroop_learn were overridden too.
  const [learningRate, setLearningRate] = useState("");
  const [installModes, setInstallModes] = useState<ExecutionModeInfo[]>([]);
  // #763: the composition's own matrix knows what the install-level list can't
  // — e.g. a plain Composition trains under Python only when it has learning
  // pathways. Fall back to the install list when it's absent (no model loaded
  // yet, or an older backend).
  const executionModes = useMemo(() => {
    const perComp = compositionName ? compositionMeta[compositionName]?.executionModes : undefined;
    return perComp ?? installModes;
  }, [compositionName, compositionMeta, installModes]);
  // #868: the Execution tab's one execution mode (executionModeStore). Until
  // one is picked, training uses the install's default for training. #997:
  // that default is PyTorch, which can't train a learning-pathway
  // Composition, so training moves to a mode that can (learnModeFor).
  const [learnDefault, setLearnDefault] = useState("PyTorch");
  // What the one Execution mode control shows until a mode is picked (#868).
  const [runDefault, setRunDefault] = useState("Python");
  const chosenMode = useExecutionMode((s) => s.chosen);
  const executionMode = learnModeFor(chosenMode, learnDefault, executionModes);
  const learningProfile = compositionName ? compositionMeta[compositionName]?.learningProfile ?? null : null;

  const [phase, setPhase] = useState<JobPhase>("idle");
  const [jobId, setJobId] = useState<string | null>(null);
  // When training was submitted, for the activity log's duration (#1287).
  const learnStartedAt = useRef(0);
  const learnElapsed = () => Math.round(performance.now() - learnStartedAt.current);
  // #724: how long the last training took, for Bring up to date's estimate.
  const [lastLearnMs, setLastLearnMs] = useState<number | null>(null);
  const [progress, setProgress] = useState<ProgressEvent[]>([]);
  const [result, setResult] = useState<JobResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  // #633: the id of the failed job's full traceback, for Show details.
  const [errorId, setErrorId] = useState<string | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  // Publish each completed training (#47): the one place both completion paths
  // (the event stream and its polling fallback) meet.
  useEffect(() => {
    if (phase !== "done" || !result) return;
    setLastLearnMs(learnElapsed());
    // #672: the model now uses the weights this Learn ended with, computed
    // from the code, composition and settings it was submitted with (#674).
    if (filePath) {
      useTrainedWeights.getState().set(filePath, result.weights);
      if (result.weights?.inUse === "learned") useTrainedWeights.getState().setComputedFrom(filePath, submittedFromRef.current);
    }
    recordLearn({
      epochs: result.epochs,
      finalLoss: result.finalLoss,
      targets: submittedTargetsRef.current,
      inputs: submittedInputsRef.current,
    });
  }, [phase, result, recordLearn, filePath]);
  // #615 C: keep this training, to draw beside the next few.
  useEffect(() => {
    if (phase !== "done" || !result || !filePath || !jobId || progress.length === 0) return;
    useLearnHistory.getState().add(filePath, {
      id: jobId,
      label: trainingLabel(result.learningRate, result.epochs ?? progress.length),
      points: progress.map((p) => ({ epoch: p.epoch, loss: p.loss })),
    });
  }, [phase, result, filePath, jobId, progress]);
  const pastTrainings = useLearnHistory((s) => (filePath ? s.byFile[filePath] : undefined));

  const closeStream = useCallback(() => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
  }, []);

  // New model: reset everything, including any live stream.
  useEffect(() => {
    closeStream();
    setPhase("idle");
    setJobId(null);
    setProgress([]);
    setResult(null);
    setError(null);
    setErrorId(null);
  }, [filePath, closeStream]);

  useEffect(() => closeStream, [closeStream]);

  // Backend capability detection (#537): probe which ExecutionMode backends
  // this install supports, and default the selector to the server's choice.
  useEffect(
    () =>
      askInstallModes((data) => {
        setInstallModes(data.modes ?? []);
        // Not over a choice made while the answer was awaited (#816).
        if (data.defaultLearn) setLearnDefault(data.defaultLearn);
        if (data.defaultRun) setRunDefault(data.defaultRun);
      }),
    [],
  );

  // Pick the composition: keep the canvas-active one if it's learnable,
  // else the first autodiff comp in the model.
  useEffect(() => {
    if (learnableComps.length === 0) {
      setCompositionName(null);
      return;
    }
    setCompositionName(
      activeComposition && learnableComps.includes(activeComposition)
        ? activeComposition
        : learnableComps[0],
    );
  }, [learnableComps, activeComposition]);

  // Derive input (INPUT role) and target (OUTPUT role) nodes from the store
  // graph — same role-based derivation the Run panel uses (#366/#420), with
  // targets keyed by output nodes since autodiff targets pair 1:1 with them.
  useEffect(() => {
    if (!filePath || storeNodes.length === 0) {
      setInputNodes([]);
      setTargetNodes([]);
      return;
    }
    const candidates = storeNodes.filter(
      (node) => node.type !== "compositionNode" && !node.parentId,
    );
    const collect = (node: (typeof candidates)[number], kind: "input" | "output"): LearnNodeInfo => {
      const data = node.data as any;
      const ports: PortInfo[] = (kind === "input" ? data?.inputPorts : data?.outputPorts) || [];
      const shape = ports[0]?.shape || [];
      return {
        name: data?.label || node.id,
        varName: data?.varName || node.id,
        shape,
        ports,
        // Targets pair with the node's primary output, one array (#358).
        sizes: gridPortSizes(ports, shape, kind === "input"),
        labelsDicts: data?.labelsDicts,
      };
    };
    // #997: which nodes get grids depends on how the composition learns — a
    // learning pathway's generated TARGET node is not an input, and a Hebbian
    // model has no targets at all.
    const nameOf = (node: (typeof candidates)[number]) => (node.data as any)?.label || node.id;
    const grid = learnGridNodes(
      candidates.map((node) => ({ name: nameOf(node), roles: (node.data as any)?.roles || [] })),
      learningProfile,
    );
    const pick = (names: string[], kind: "input" | "output") =>
      names.map((name) => collect(candidates.find((node) => nameOf(node) === name)!, kind));
    const inputs = pick(grid.inputs, "input");
    const targets = pick(grid.targets, "output");
    setInputNodes(inputs);
    setTargetNodes(targets);

    const sameFile = gridFileRef.current === filePath;
    gridFileRef.current = filePath;
    const pending = pendingSetRef.current;
    const want = pending ?? trainingSetNameRef.current;
    const sets = setsFor(inputSets, "learn", compositionName, compositionNames.length);
    const kept = sameFile && want ? sets.find((s) => s.name === want) : undefined;
    const prev = cellsRef.current;
    // Taken once the set it names is here (or it asks to keep the typed trials).
    if (kept || pending === TYPED || !sameFile) pendingSetRef.current = null;
    const keepTyped = typedRef.current || pending === TYPED;
    if (!kept && sameFile && want === TYPED && keepTyped && [...inputs, ...targets].some((n) => prev.inputs[n.varName] || prev.targets[n.varName])) {
      // #673: keep the typed trials, node by node; a new node gets defaults.
      const keep = (cells: Record<string, string[][]>, nodes: LearnNodeInfo[]) =>
        Object.fromEntries(nodes.map((n) => [
          n.varName,
          cells[n.varName]?.length === numTrials && cells[n.varName].every((t) => t.length === gridWidth(n))
            ? cells[n.varName]
            : defaultCells(gridWidth(n), numTrials),
        ]));
      setInputCells(keep(prev.inputs, inputs));
      setTargetCells(keep(prev.targets, targets));
      return;
    }
    setInputChoices({});
    setTargetChoices({});

    const inDefaults: Record<string, string[][]> = {};
    for (const node of inputs) inDefaults[node.varName] = defaultCells(gridWidth(node), numTrials);
    const tgtDefaults: Record<string, string[][]> = {};
    for (const node of targets) tgtDefaults[node.varName] = defaultCells(gridWidth(node), numTrials);
    // #1216: a model that declares its own training sets opens with the first
    // small enough to preload.
    const declared = kept ?? preloadable(sets);
    const ins = declared ? cellsFromSet(flatSet(declared.inputs), inputs) : null;
    const tgts = targetCellsFromSet(declared, targets, ins?.trials);
    if (declared && ins && tgts && ins.trials === tgts.trials) {
      setInputCells(ins.cells);
      setTargetCells(tgts.cells);
      setNumTrials(ins.trials);
      if (declared.epochs) setEpochs(declared.epochs);
      setTrainingSetName(declared.name);
      typedRef.current = false;
    } else {
      setInputCells(inDefaults);
      setTargetCells(tgtDefaults);
      setTrainingSetName("");
      typedRef.current = false;
    }
    // numTrials intentionally omitted: trial-count changes are handled by
    // resizeTrials below, preserving existing cell values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath, storeNodes, inputSets, learningProfile]);

  const trainingSets = useMemo(
    () => setsFor(inputSets, "learn", compositionName, compositionNames.length),
    [inputSets, compositionName, compositionNames.length],
  );

  // Switch the grids to a declared training set. "Typed trials (not saved)"
  // keeps the trials shown, to change without changing the code (#673).
  const applyTrainingSet = useCallback(
    (name: string) => {
      const chosen = trainingSets.find((s) => s.name === name);
      const ins = chosen ? cellsFromSet(flatSet(chosen.inputs), inputNodes) : null;
      const tgts = targetCellsFromSet(chosen, targetNodes, ins?.trials);
      if (chosen && ins && tgts && ins.trials === tgts.trials) {
        setInputCells(ins.cells);
        setTargetCells(tgts.cells);
        setInputChoices({});
        setTargetChoices({});
        setNumTrials(ins.trials);
        if (chosen.epochs) setEpochs(chosen.epochs);
        setTrainingSetName(name);
        typedRef.current = false;
      } else {
        markTyped();
      }
    },
    [trainingSets, inputNodes, targetNodes],
  );

  // #673: a changed cell or trial count means the trials are no longer the set's.
  const editInputCells = useCallback((next: React.SetStateAction<Record<string, string[][]>>) => {
    setInputCells(next);
    markTyped();
  }, []);
  const editTargetCells = useCallback((next: React.SetStateAction<Record<string, string[][]>>) => {
    setTargetCells(next);
    markTyped();
  }, []);

  const resizeTrials = useCallback(
    (next: number) => {
      const clamped = Math.max(1, Math.min(100, next));
      setNumTrials(clamped);
      const resize = (cells: Record<string, string[][]>, nodes: LearnNodeInfo[]) => {
        const out: Record<string, string[][]> = {};
        for (const node of nodes) {
          const size = gridWidth(node);
          const prev = cells[node.varName] || [];
          out[node.varName] = Array.from({ length: clamped }, (_, t) =>
            prev[t] ? [...prev[t]] : Array.from({ length: size }, (_, i) => (i === t % size ? "1" : "0")),
          );
        }
        return out;
      };
      setInputCells((c) => resize(c, inputNodes));
      setTargetCells((c) => resize(c, targetNodes));
      // A label chosen for a trial that is gone doesn't come back with it.
      const keep = (c: Record<string, string>) =>
        Object.fromEntries(Object.entries(c).filter(([k]) => Number(k.split("|")[1]) < clamped));
      setInputChoices(keep);
      setTargetChoices(keep);
      markTyped();
    },
    [inputNodes, targetNodes],
  );

  const allCellsValid = useMemo(() => {
    const check = (cells: Record<string, string[][]>, nodes: LearnNodeInfo[]) =>
      nodes.every((n) => (cells[n.varName] || []).every((trial) => trial.every(isValidCell)));
    return check(inputCells, inputNodes) && check(targetCells, targetNodes);
  }, [inputCells, targetCells, inputNodes, targetNodes]);

  const lrValid = learningRate.trim() === "" || Number.isFinite(Number(learningRate.trim()));
  // #674: publish the learning settings' version, for what was trained with them.
  useEffect(() => {
    if (!lrValid) return;
    useInputVersions.getState().setVersion(
      "learnSettings",
      learnSettingsVersion(epochs, learningRate.trim() === "" ? null : Number(learningRate.trim())),
    );
  }, [epochs, learningRate, lrValid]);

  // #673: what the trial-set menu needs from this tab. A Learn node is one
  // row of boxes; several ports are written as one list per port.
  const trialSetNodes = useMemo<TrialSetNode[]>(() => {
    const describe = (n: LearnNodeInfo, role: "input" | "target"): TrialSetNode => ({
      varName: n.varName,
      name: n.name,
      role,
      ports: n.sizes.map((size, p) => ({
        name: n.ports[p]?.name,
        size,
        labels: role === "input"
          ? Object.fromEntries(
              nodePortLabels(n.labelsDicts, "input", n.sizes.length)[p]
                ?.filter((l) => l.value !== null)
                .map((l) => [l.label, (l.value as number[]).flat(Infinity) as number[]]) ?? [],
            )
          : {},
      })),
    });
    return [...inputNodes.map((n) => describe(n, "input")), ...targetNodes.map((n) => describe(n, "target"))];
  }, [inputNodes, targetNodes]);
  const numbersOf = useCallback((cells: Record<string, string[][]>, nodes: LearnNodeInfo[]) => {
    const out: Record<string, number[][]> = {};
    for (const n of nodes) {
      out[n.varName] = (cells[n.varName] || []).map(
        (trial) => trialForPorts(trial.map((c) => Number(c.trim())), n.sizes) as number[],
      );
    }
    return out;
  }, []);
  const typedTrials = useCallback(
    (): TrialsPayload | string =>
      allCellsValid
        ? { inputs: numbersOf(inputCells, inputNodes), targets: numbersOf(targetCells, targetNodes), epochs }
        : "Some boxes aren't numbers yet: fix the ones marked in red first.",
    [allCellsValid, numbersOf, inputCells, inputNodes, targetCells, targetNodes, epochs],
  );
  const blankTrials = useCallback((): TrialsPayload => {
    const zero = (nodes: LearnNodeInfo[]) =>
      Object.fromEntries(nodes.map((n) => [n.varName, [trialForPorts(Array(gridWidth(n)).fill(0), n.sizes) as number[]]]));
    return { inputs: zero(inputNodes), targets: zero(targetNodes), epochs };
  }, [inputNodes, targetNodes, epochs]);
  const loadParsed = useCallback(
    (parsed: ParsedTrials) => {
      const cells = (values: Record<string, unknown[]>, nodes: LearnNodeInfo[]) =>
        Object.fromEntries(nodes.map((n) => [n.varName, (values[n.varName] ?? []).map((t) => (flatTrial(t) as number[]).map(String))]));
      setInputCells(cells(parsed.inputs, inputNodes));
      setTargetCells(cells(parsed.targets, targetNodes));
      setInputChoices({});
      setTargetChoices({});
      setNumTrials(parsed.trials);
      if (parsed.epochs) setEpochs(parsed.epochs);
      markTyped();
    },
    [inputNodes, targetNodes],
  );
  // The Inspector's "Open in the Learn tab" (#673).
  const setRequest = useTrialSetRequest((s) => s.request);
  useEffect(() => {
    if (setRequest?.kind !== "learn" || !trainingSets.some((s) => s.name === setRequest.name)) return;
    applyTrainingSet(setRequest.name);
    useTrialSetRequest.getState().done();
  }, [setRequest, trainingSets, applyTrainingSet]);

  // #882: tell the running-status notice how the training ended.
  const endNotice = useCallback((status: string, snap?: { result?: JobResult | null; error?: string | null }) => {
    const name = useExecutionNotice.getState().going?.name ?? "";
    const stopped = snap?.result?.stopped;
    if (status === "done" && stopped) {
      useExecutionNotice.getState().end({
        kind: "learn",
        name,
        outcome: stopped.reason === "time" ? "limit" : "stopped",
        done: stopped.epochsFinished,
        total: stopped.epochs,
        limitS: stopped.limit,
        note: "The weights from those epochs are kept. The Learning section can go back to the weights before it.",
      });
    } else if (status === "done") {
      useExecutionNotice.getState().end({ kind: "learn", name, outcome: "finished" });
    } else if (status === "canceled") {
      useExecutionNotice.getState().end({
        kind: "learn",
        name,
        outcome: "stopped",
        note: "No epoch had finished, so nothing was learned.",
      });
    } else {
      useExecutionNotice.getState().end({ kind: "learn", name, outcome: "error" });
    }
  }, []);

  const subscribe = useCallback(
    (id: string) => {
      closeStream();
      const es = new EventSource(`/api/jobs/${id}/events`);
      eventSourceRef.current = es;
      es.onmessage = (msg) => {
        let ev: any;
        try {
          ev = JSON.parse(msg.data);
        } catch {
          return;
        }
        if (ev.type === "progress") {
          setProgress((p) => [...p, { epoch: ev.epoch, epochs: ev.epochs, loss: ev.loss, metric: ev.metric, outputs: ev.outputs }]);
          if (typeof ev.epoch === "number" && typeof ev.epochs === "number") {
            useExecutionNotice.getState().update("learn", { progress: { done: ev.epoch, total: ev.epochs } });
          }
          return;
        }
        if (ev.type === "training") {
          // #882: the training itself has begun, after PsyNeuLink loaded and
          // the model was built; Learn's limit counts from here.
          const g = useExecutionNotice.getState().going;
          if (g?.kind === "learn" && g.limitFromS == null) {
            useExecutionNotice.getState().update("learn", { limitFromS: Math.max(0, (Date.now() - g.startedAt) / 1000) });
          }
          return;
        }
        // Terminal: close the stream and pull the final snapshot for the
        // result payload (the SSE terminal event only carries status/error).
        es.close();
        eventSourceRef.current = null;
        if (ev.type === "done") {
          recordActivity("learn", "Learning finished", { outcome: "ok", durationMs: learnElapsed() });
          fetch(`/api/jobs/${id}`)
            .then((r) => r.json())
            .then((snap) => {
              setResult(snap.result || null);
              setPhase(snap.result?.diverged ? "diverged" : "done");
              endNotice("done", snap);
            })
            .catch(() => {
              setPhase("done");
              endNotice("done");
            });
        } else if (ev.type === "canceled") {
          recordActivity("learn", "Learning cancelled", { outcome: "cancelled", durationMs: learnElapsed() });
          setPhase("canceled");
          endNotice("canceled");
        } else {
          endNotice("error");
          recordActivity("learn", "Learning failed", { outcome: "failed", durationMs: learnElapsed(), reason: String(ev.error || "Training failed").slice(0, 300) });
          setError(ev.error || "Training failed");
          setErrorId(ev.errorId || null);
          setPhase("error");
        }
      };
      es.onerror = () => {
        // EventSource auto-reconnects; replay-from-history on reconnect would
        // duplicate progress rows, so rebuild from the snapshot instead.
        es.close();
        eventSourceRef.current = null;
        fetch(`/api/jobs/${id}`)
          .then((r) => r.json())
          .then((snap) => {
            setProgress(snap.progress || []);
            if (snap.status === "done") {
              setResult(snap.result || null);
              setPhase(snap.result?.diverged ? "diverged" : "done");
              endNotice("done", snap);
            } else if (snap.status === "error") {
              setError(snap.error || "Training failed");
              setErrorId(snap.result?.errorId || null);
              setPhase("error");
              endNotice("error");
            } else if (snap.status === "canceled") {
              setPhase("canceled");
              endNotice("canceled");
            } else {
              subscribe(id);
            }
          })
          .catch(() => {
            setError("Lost connection to the training job");
            setPhase("error");
          });
      };
    },
    [closeStream, endNotice],
  );

  // #674: what this training is computed from, besides the code and the
  // composition: everything the Learn form sends. Small, hashed per edit.
  const learnSettings = useMemo(
    () => versionOf({ inputCells, targetCells, inputChoices, targetChoices, epochs, learningRate, executionMode }),
    [inputCells, targetCells, inputChoices, targetChoices, epochs, learningRate, executionMode],
  );
  const [learnFrom, setLearnFrom] = useState<ComputedFrom | null>(null);
  // The code's version, hashed only after edits pause and only while there is
  // a training to compare it with (the #337 rule: typing pays nothing).
  // Subscribed outside React, so a keystroke doesn't re-render the panel.
  const [codeNow, setCodeNow] = useState<string | null>(null);
  useEffect(() => {
    if (!learnFrom) return;
    let id: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = useModelStore.subscribe((s, prev) => {
      if (s.source === prev.source) return;
      clearTimeout(id);
      id = setTimeout(() => setCodeNow(cachedSourceHash(useModelStore.getState().source)), CHECK_DELAY_MS);
    });
    return () => {
      unsubscribe();
      clearTimeout(id);
    };
  }, [learnFrom]);
  const learnStale = useMemo(
    () => changedInputs(learnFrom, { code: codeNow, composition: compositionName, learnSettings }),
    [learnFrom, codeNow, compositionName, learnSettings],
  );
  useEffect(() => setLearnFrom(null), [filePath]);

  const learnTrials = trialsOf(inputCells);
  const neverFinishes = useNeverFinishes(compositionName, learnTrials);
  const handleStart = useCallback(async () => {
    if (!filePath || !compositionName) return;
    // #880: Run and Learn lock each other; while a run is going, Learn waits.
    if (useRunActivity.getState().running) return;
    // #799: as for a run, in every execution mode: training waits for its trials too.
    const why = whyNeverFinishes(useModelStore.getState().schedules, compositionName, learnTrials);
    if (why) {
      notStarted(why, "learn");
      return;
    }
    learnStartedAt.current = performance.now();
    // #674: record what this training is computed from.
    const code = cachedSourceHash(useModelStore.getState().source);
    setCodeNow(code);
    setLearnFrom({ code, composition: compositionName, learnSettings });
    recordActivity("learn", `Learning started: ${compositionName}`, { composition: compositionName, epochs, executionMode });
    setPhase("submitting");
    setError(null);
    setResult(null);
    setProgress([]);
    setJobId(null);

    const toNumbers = (cells: Record<string, string[][]>, nodes: LearnNodeInfo[]) => {
      // A multi-port node's trial goes as one array per port (#358).
      const out: Record<string, (number[] | number[][])[]> = {};
      for (const node of nodes) {
        out[node.varName] = (cells[node.varName] || []).map((trial) =>
          trialForPorts(trial.map((c) => Number(c.trim())), node.sizes),
        );
      }
      return out;
    };
    // Training inputs send a chosen label as its text, as the Run panel does
    // (#459), and PsyNeuLink swaps it for the value. Targets always go as
    // numbers: a chosen target label has already filled its boxes, because
    // PsyNeuLink's learn() rejects a label target as "must be numeric".
    const withLabels = (numbers: Record<string, (number[] | number[][])[]>, nodes: LearnNodeInfo[]) => {
      const out: Record<string, unknown[]> = {};
      for (const node of nodes) {
        out[node.varName] = (numbers[node.varName] || []).map((trial, t) => {
          const ports = node.sizes.length > 1 ? (trial as unknown[]).slice() : [trial as unknown];
          let any = false;
          ports.forEach((_, p) => {
            const label = inputChoices[choiceKey(node.varName, t, p)];
            if (label) {
              ports[p] = label;
              any = true;
            }
          });
          if (!any) return trial;
          return node.sizes.length > 1 ? ports : ports[0];
        });
      }
      return out;
    };

    try {
      const body: any = {
        kind: "learn",
        file_path: execPath,
        composition_name: compositionName,
        inputs: withLabels(toNumbers(inputCells, inputNodes), inputNodes),
        targets: toNumbers(targetCells, targetNodes),
        epochs,
        execution_mode: executionMode,
      };
      // Frozen at submit time for learnResultsStore, keyed by node name.
      submittedFromRef.current = {
        code: cachedSourceHash(useModelStore.getState().source),
        composition: compositionName,
        learnSettings: learnSettingsVersion(epochs, learningRate.trim() === "" ? null : Number(learningRate.trim())),
      };
      submittedTargetsRef.current = Object.fromEntries(
        targetNodes.map((n) => [n.name, body.targets[n.varName] as number[][]]),
      );
      const numericInputs = toNumbers(inputCells, inputNodes);
      submittedInputsRef.current = Object.fromEntries(
        inputNodes.map((n) => [n.name, numericInputs[n.varName] as number[][]]),
      );
      if (learningRate.trim() !== "") body.learning_rate = Number(learningRate.trim());

      const resp = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        setError(
          resp.status === 409
            ? `${err.detail || "Another job is already running."} Wait for it to finish or cancel it first.`
            : err.detail || `Failed to start training (HTTP ${resp.status})`,
        );
        recordActivity("learn", "Learning failed to start", { outcome: "failed", status: resp.status, reason: String(err.detail || "").slice(0, 300) });
        setPhase("error");
        return;
      }
      const job = await resp.json();
      setJobId(job.id);
      setPhase("running");
      // #882: the running-status notice, with Learn's own limit.
      useExecutionNotice.getState().start({
        kind: "learn",
        name: compositionName,
        startedAt: Date.now() - (performance.now() - learnStartedAt.current),
        progress: { done: 0, total: epochs },
        limitS: typeof job.limit === "number" ? job.limit : null,
        baseS: typeof job.limit === "number" ? job.limit : null,
        estimateS: lastLearnMs != null ? lastLearnMs / 1000 : null,
      });
      subscribe(job.id);
    } catch (e: any) {
      recordActivity("learn", "Learning failed to start", { outcome: "failed", reason: String(e.message || e).slice(0, 300) });
      setError(e.message || "Failed to start training");
      setPhase("error");
    }
  }, [filePath, compositionName, inputCells, targetCells, inputNodes, targetNodes, epochs, learningRate, executionMode, subscribe, learnSettings, lastLearnMs]);

  // #882: Stop learning has been asked for; the training is ending.
  const [stopping, setStopping] = useState(false);
  useEffect(() => {
    if (phase !== "running" && phase !== "submitting") setStopping(false);
  }, [phase]);
  const handleCancel = useCallback(async () => {
    if (!jobId) return;
    setStopping(true);
    try {
      await fetch(`/api/jobs/${jobId}`, { method: "DELETE" });
      // Terminal "canceled" arrives over the SSE stream.
    } catch {
      // The SSE error path will surface any real failure.
    }
  }, [jobId]);

  // #882: Keep going gives the training as long again as its setting.
  const keepGoing = useCallback(async () => {
    if (!jobId) return;
    const base = useExecutionNotice.getState().going?.baseS ?? null;
    try {
      const resp = await fetch(`/api/jobs/${jobId}/extend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seconds: base }),
      });
      const snap = resp.ok ? await resp.json() : null;
      if (snap && typeof snap.limit === "number") useExecutionNotice.getState().update("learn", { limitS: snap.limit });
    } catch {
      // At worst it stops at its limit, keeping what it learned.
    }
  }, [jobId]);
  useEffect(() => {
    useExecutionNotice.getState().setActions("learn", { stop: () => void handleCancel(), keepGoing: () => void keepGoing() });
  }, [handleCancel, keepGoing]);
  useEffect(() => () => useExecutionNotice.getState().setActions("learn", { stop: null, keepGoing: null }), []);

  // #724: what the out-of-date summary needs from this view: whether the
  // training shown is out of date (the one check's answer above), Learn
  // again, and how long the last training took. Never redone automatically.
  const startRef = useRef(handleStart);
  startRef.current = handleStart;
  const refreshLearn = useCallback(() => startRef.current(), []);
  const learnBusy = phase === "submitting" || phase === "running";
  useEffect(() => {
    useOutOfDate.getState().publish("learn", {
      because: phase === "done" ? learnStale : [],
      refresh: refreshLearn,
      ready: !learnBusy && allCellsValid && lrValid && !!compositionName,
      busy: learnBusy,
      lastMs: lastLearnMs,
    });
  }, [phase, learnStale, refreshLearn, learnBusy, allCellsValid, lrValid, compositionName, lastLearnMs]);

  // #868: the Learn button is in the Execution tab's row of controls; tell it
  // whether training can start, why not, and how to start and cancel it.
  const cancelRef = useRef(handleCancel);
  cancelRef.current = handleCancel;
  const learnable = !!filePath && !emptyModel && learnableComps.length > 0;
  // #880: Run and Learn lock each other; while a run is going, Learn waits.
  const runGoing = useRunActivity((s) => s.running);
  const stopKeys = useShortcutKeys("app.stop");
  const learnWhy = learnBlocked({
    learnable,
    composition: compositionName,
    runInProgress: runGoing ? runBlocksLearn(stopKeys) : null,
    neverFinishes: neverFinishes ? cantFinish(neverFinishes) : null,
    cellsValid: allCellsValid,
    rateValid: lrValid,
  });
  const learnProgress =
    phase === "submitting" ? "Learning…" : phase === "running" ? `Learning… epoch ${progress.length}/${epochs}` : null;
  useEffect(() => {
    useLearnControl.getState().publish({
      learnable,
      why: learnWhy,
      busy: learnBusy,
      progress: learnProgress,
      start: () => void startRef.current(),
      cancel: () => void cancelRef.current(),
      stopping,
      neverFinishes: neverFinishes ? { why: neverFinishes, trials: learnTrials } : null,
    });
  }, [learnable, learnWhy, learnBusy, learnProgress, neverFinishes, learnTrials, stopping]);
  useEffect(() => () => useLearnControl.getState().publish(NO_LEARN), []);

  // ---- Render -------------------------------------------------------------

  if (!filePath) {
    return <div style={{ padding: "4px 0", color: "var(--pnv-text-hint)", fontSize: "var(--pnv-fs-13)" }}>Load a model to configure learning.</div>;
  }

  if (emptyModel) return <EmptyModelNotice to="train" />; // #704

  if (learnableComps.length === 0) {
    return (
      <div data-testid="learn-not-learnable" style={{ padding: "4px 0", color: "var(--pnv-text-muted)", fontSize: "var(--pnv-fs-13)", lineHeight: 1.6 }}>
        <strong>No learning-capable composition in this model.</strong>
        <br />
        Training needs an <code>AutodiffComposition</code> (trains under PyTorch) or a{" "}
        <code>Composition</code> with a learning pathway or a learning mechanism (trains under
        Python, through PsyNeuLink&apos;s own learning mechanisms). This model has neither, so it
        can be run but not trained. The bundled <code>autodiff_feedforward</code>,{" "}
        <code>hebbian_learning</code> and <code>td_learning</code> demos are trainable examples.
        {/* #657: or add PsyNeuLink's learning to a pathway of this model. */}
        {canAddLearningToComposition(activeComposition ?? compositionNames[0] ?? null) && (
          <div style={{ marginTop: 10 }}>
            <Button
              kind="secondary"
              data-testid="learn-add-learning"
              onClick={() => openAddLearningForComposition((activeComposition ?? compositionNames[0])!)}
            >
              Add learning to a pathway…
            </Button>
          </div>
        )}
      </div>
    );
  }

  const busy = phase === "submitting" || phase === "running";
  const lastLoss = progress.length > 0 ? progress[progress.length - 1].loss : null;
  // #997: name the numbers for what they are — loss, prediction error, error
  // at target, or weight change.
  const metric = learnMetric(
    learningProfile,
    phase === "done" ? result?.metric : null,
    progress[progress.length - 1]?.metric,
  );
  const metricWord = metric.label.toLowerCase();
  // The metric by epoch (#615): epochs 1…N on the axis (it began at 0, where
  // there is no epoch), ticks every 1, 5 or 10, as the run charts.
  // #615 C: the last few trainings of this model beside this one, to compare.
  const earlier = (pastTrainings ?? []).filter((t) => t.id !== jobId).slice(0, KEEP_TRAININGS);
  const learnTrace = {
    x: progress.map((p) => p.epoch),
    y: progress.map((p) => p.loss),
    type: "scatter" as const,
    mode: progress.length > 60 ? ("lines" as const) : ("lines+markers" as const),
    name: earlier.length > 0 ? `this training (${trainingLabel(learningRate.trim() || null, epochs)})` : metricWord,
    line: { color: paletteColor("--pnv-chart-1"), width: 2 },
    marker: { size: 5 },
  };
  const earlierTraces = earlier.map((t, k) => ({
    x: t.points.map((p) => p.epoch),
    y: t.points.map((p) => p.loss),
    type: "scatter" as const,
    mode: "lines" as const,
    name: `${k === 0 ? "before" : `${k + 1} before`} (${t.label})`,
    line: { color: paletteColor(seriesColorToken(k + 1)), width: 1.5 },
  }));
  const learnTraces = [learnTrace, ...earlierTraces];
  const learnN = Math.max(
    progress.reduce((m, p) => Math.max(m, p.epoch), 0),
    ...earlier.map((t) => t.points.reduce((m, p) => Math.max(m, p.epoch), 0)),
  );
  const learnLayout = {
    ...chartLayout({ n: learnN, xTitle: "Epoch", yTitle: metric.label, plotHeight: 200, entries: learnTraces.length }),
    yaxis: { title: { text: metric.label }, rangemode: "tozero" as const, automargin: true },
  };
  // #868: the mode picked can't train: say which one training uses instead.
  const modeLabel = (id: string) => executionModes.find((m) => m.id === id)?.label ?? id;
  // Nothing picked yet: the control shows the mode for running, and training
  // uses the install's default for training; say so when they differ.
  const modeNote =
    chosenMode && chosenMode !== executionMode
      ? `Learns in ${modeLabel(executionMode)}: ${modeLabel(chosenMode)} can't train this composition.`
      : !chosenMode && executionMode !== runDefault
        ? `Learns in ${modeLabel(executionMode)}, the default for training.`
        : null;

  return (
    <div style={{ padding: "4px 0", fontSize: "var(--pnv-fs-13)" }}>
      {/* Config row */}
      <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
        {learnableComps.length > 1 && (
          <label>
            Composition{" "}
            <select
              value={compositionName ?? ""}
              onChange={(e) => setCompositionName(e.target.value)}
              disabled={busy}
            >
              {learnableComps.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </label>
        )}
        {/* #673: always shown, with the sets in the code and the typed trials. */}
        <TrialSetBar
          kind="learn"
          testId="learn-training-set"
          sets={trainingSets}
          value={trainingSetName}
          onChoose={applyTrainingSet}
          onExpect={(name) => {
            pendingSetRef.current = name;
          }}
          composition={compositionName}
          nodes={trialSetNodes}
          typed={typedTrials}
          blank={blankTrials}
          onLoad={loadParsed}
          disabled={busy}
          labelStyle={{ display: "flex", alignItems: "center", gap: 4 }}
        />
        <label>
          Trials{" "}
          <input
            type="number"
            min={1}
            max={100}
            value={numTrials}
            data-testid="learn-trials"
            onChange={(e) => resizeTrials(Number(e.target.value))}
            disabled={busy}
            style={{ width: 52 }}
          />
        </label>
        <label>
          Epochs{" "}
          <input
            type="number"
            min={1}
            max={100000}
            value={epochs}
            data-testid="learn-epochs"
            onChange={(e) => setEpochs(Math.max(1, Number(e.target.value)))}
            disabled={busy}
            style={{ width: 70 }}
          />
        </label>
        <label data-tip="Leave empty to use the model's own learning rate">
          Learning rate{" "}
          <input
            type="text"
            value={learningRate}
            onChange={(e) => setLearningRate(e.target.value)}
            disabled={busy}
            placeholder="model default"
            style={{ width: 80, borderColor: lrValid ? undefined : "var(--pnv-danger)" }}
          />
        </label>
        <RunSign composition={compositionName} why={neverFinishes} testId="learn-sign" />
      </div>
      <div style={{ marginTop: -6, marginBottom: 8 }}>
        <TrialSetHint kind="learn" />
      </div>
      {modeNote && (
        <div data-testid="learn-mode-note" style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-muted)", marginBottom: 6 }}>
          {modeNote}
        </div>
      )}

      {/* #672: which weights the next Learn starts from. */}
      <TrainedWeightsLine tab="learn" />

      {/* #674: the training's inputs changed since: its results and loss
          chart stay, dimmed, with one action to train again. */}
      {phase === "done" && (
        <OutOfDateNote
          because={learnStale}
          since="this training"
          onRefresh={handleStart}
          refreshLabel="Learn again"
          testId="learn-out-of-date"
        />
      )}
      <div
        data-testid="learn-results-body"
        data-stale={phase === "done" && learnStale.length > 0 ? "true" : "false"}
        className={phase === "done" && learnStale.length > 0 ? "pnv-out-of-date" : undefined}
      >
      {/* Status line */}
      {phase !== "idle" && (
        <div style={{ marginBottom: 10, color: "var(--pnv-text-secondary)" }}>
          {phase === "submitting" && "Submitting job…"}
          {phase === "running" && (
            <span>
              Training… epoch {progress.length}/{epochs}
              {lastLoss != null && <> — {metricWord} {formatMetricValue(lastLoss)}</>}
              {jobId && <span style={{ color: "var(--pnv-text-faint)" }}> (job {jobId})</span>}
            </span>
          )}
          {phase === "diverged" && result?.diverged && (
            <span data-testid="learn-diverged" style={{ color: "var(--pnv-danger)", fontWeight: 600 }}>
              Training diverged{result.diverged.epoch != null && <> at epoch {result.diverged.epoch}</>} (the{" "}
              {metricWord} {result.diverged.value === "nan" ? "stopped being a number" : "became infinite"}). Try a
              smaller learning rate.
            </span>
          )}
          {phase === "done" && result?.stopped && (
            <span data-testid="learn-stopped" style={{ color: "var(--pnv-warning-text)", fontWeight: 600 }}>
              {learnStoppedText(result.stopped)}
            </span>
          )}
          {phase === "done" && !result?.stopped && (
            <span style={{ color: "var(--pnv-success)", fontWeight: 600 }}>
              Training complete — final {metricWord}{" "}
              {formatMetricValue(result?.finalLoss)} after{" "}
              {result?.epochs ?? progress.length} epochs
            </span>
          )}
          {/* #357: per-trial times, as the Run panel shows them (#334). */}
          {phase === "done" && (result?.trial_seconds?.length ?? 0) > 0 && (
            <div
              data-testid="learn-trial-seconds"
              data-tip={`Each trial's mean time over the ${result?.epochs ?? ""} epochs`}
              style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-secondary)", marginTop: 2 }}
            >
              Per trial:{" "}
              {result!.trial_seconds!.map((sec, i) => (
                <span key={i} data-testid="learn-trial-time">
                  {i > 0 ? ", " : ""}
                  Trial {i + 1} · {sec < 0.01 ? sec.toFixed(3) : sec.toFixed(2)} s
                </span>
              ))}
            </div>
          )}
          {phase === "done" &&
            (result?.warnings ?? []).map((w) => (
              <div key={w} style={{ color: "var(--pnv-warning)" }}>{w}</div>
            ))}
          {/* #766: the concrete PsyNeuLink call, and (#765) why the resolved
              backend differs from the selection when it does. One component so
              Run and Learn present the same fact identically. */}
          {phase === "done" && (
            <PnlCallLine call={result?.pnlCall} reason={result?.executionModeReason} />
          )}
          {phase === "canceled" && (
            <span data-testid="learn-stopped" style={{ color: "var(--pnv-warning)", fontWeight: 600 }}>
              Learning stopped. No epoch had finished, so nothing was learned.
            </span>
          )}
          {phase === "error" && (
            <span style={{ color: "var(--pnv-danger)", whiteSpace: "pre-wrap" }}>{error}</span>
          )}
          {phase === "error" && errorId && <ErrorDetailsToggle key={errorId} errorId={errorId} />}
        </div>
      )}

      {/* Live loss chart */}
      {progress.length > 0 && (
        <div data-testid="learn-metric-chart" style={{ marginBottom: 12 }}>
          <div style={{ ...CHART_TITLE_STYLE, marginBottom: 4 }}>
            <span data-testid="learn-metric-title" data-tip={spell(`${metric.description} (${metric.unit})`)}>
              {metric.label} by Epoch
            </span>
            {/* #615: the chart as PNG or SVG, or its points as CSV. */}
            <ChartExportMenu
              what={`${metric.label} by Epoch`}
              testId="learn-metric-chart"
              fileName={(ext) => chartFileName(filePath, `${metric.label} by Epoch`, ext)}
              figure={() => exportFigure(learnTraces, learnLayout, `${metric.label} by Epoch`)}
              csv={() => epochCsv(progress, metric.label)}
            />
          </div>
          {metric.id !== "loss" && (
            <div data-testid="learn-metric-note" style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-hint)", marginBottom: 4 }}>
              {spell(metric.description)} Shown as {metric.unit}.
            </div>
          )}
          {earlier.length > 0 && (
            <div style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-hint)", marginBottom: 4 }}>
              With this model&apos;s {earlier.length === 1 ? "last training" : `last ${earlier.length} trainings`} for comparison.{" "}
              <Button kind="link" data-testid="learn-forget-earlier" onClick={() => filePath && useLearnHistory.getState().clear(filePath)}>
                Hide them
              </Button>
            </div>
          )}
          <Plot
            data={learnTraces}
            layout={learnLayout}
            config={{ responsive: true, displayModeBar: false }}
            style={{ width: "100%" }}
          />
        </div>
      )}
      {/* #615 C: accuracy by epoch, and the outputs against their targets. */}
      {progress.length > 0 && (
        <LearnCharts
          progress={progress}
          targets={submittedTargetsRef.current}
          finalOutputs={
            phase === "done" && Array.isArray(result?.results)
              ? (result!.results as unknown[]).map((r) => (r && typeof r === "object" && !Array.isArray(r) && "output" in r ? (r as { output: unknown }).output : r))
              : null
          }
        />
      )}
      </div>

      {/* Inputs / targets grids */}
      <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
        <NodeGrid
          title="Training inputs"
          nodes={inputNodes}
          cells={inputCells}
          setCells={editInputCells}
          choices={inputChoices}
          setChoices={setInputChoices}
          kind="input"
          modelLabels={modelLabels}
          disabled={busy}
        />
        {learningProfile?.kind === "pathway" && targetNodes.length === 0 ? (
          <div data-testid="learn-no-targets" style={{ minWidth: 220, maxWidth: 360 }}>
            <div style={{ fontSize: "var(--pnv-fs-12)", fontWeight: 600, color: "var(--pnv-text-body)", marginBottom: 6, borderBottom: "1px solid var(--pnv-border-faint)", paddingBottom: 3 }}>
              Targets
            </div>
            <div style={{ color: "var(--pnv-text-muted)", fontSize: "var(--pnv-fs-12)", lineHeight: 1.5 }}>
              None. This model learns without a target (Hebbian learning), so there is no
              error and no loss. Training reports how much its weights change each epoch instead.
            </div>
          </div>
        ) : (
          <NodeGrid
            title="Targets (desired outputs)"
            nodes={targetNodes}
            cells={targetCells}
            setCells={editTargetCells}
            choices={targetChoices}
            setChoices={setTargetChoices}
            kind="output"
            modelLabels={modelLabels}
            disabled={busy}
          />
        )}
      </div>
    </div>
  );
}

/** A training set's target cells — or, for a model with no target nodes
 *  (Hebbian, #997), an empty grid that matches any trial count. */
function targetCellsFromSet(
  set: { targets?: Record<string, number[][]> } | undefined,
  targetNodes: LearnNodeInfo[],
  inputTrials: number | undefined,
): { cells: Record<string, string[][]>; trials: number } | null {
  if (!set) return null;
  if (targetNodes.length === 0) return inputTrials != null ? { cells: {}, trials: inputTrials } : null;
  return set.targets ? cellsFromSet(flatSet(set.targets), targetNodes) : null;
}

function NodeGrid({
  title,
  nodes,
  cells,
  setCells,
  choices,
  setChoices,
  kind,
  modelLabels,
  disabled,
}: {
  title: string;
  nodes: LearnNodeInfo[];
  cells: Record<string, string[][]>;
  setCells: React.Dispatch<React.SetStateAction<Record<string, string[][]>>>;
  choices: Record<string, string>;
  setChoices: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  kind: "input" | "output";
  modelLabels: Parameters<typeof resolveInputLabels>[0];
  disabled: boolean;
}) {
  if (nodes.length === 0) {
    return (
      <div style={{ minWidth: 220 }}>
        <div style={{ fontSize: "var(--pnv-fs-12)", fontWeight: 600, color: "var(--pnv-text-body)", marginBottom: 6 }}>{title}</div>
        <div style={{ color: "var(--pnv-text-faint)", fontSize: "var(--pnv-fs-12)" }}>No {kind === "input" ? "input" : "output"} nodes found.</div>
      </div>
    );
  }
  return (
    <div style={{ minWidth: 220 }}>
      <div style={{ fontSize: "var(--pnv-fs-12)", fontWeight: 600, color: "var(--pnv-text-body)", marginBottom: 6, borderBottom: "1px solid var(--pnv-border-faint)", paddingBottom: 3 }}>
        {title}
      </div>
      {nodes.map((node) => {
        // Several ports (#358): each port's boxes under its name, labelled
        // by element name per port.
        const multi = node.sizes.length > 1;
        const labels = multi
          ? portElementLabels(modelLabels, node.name, node.ports, kind).flat()
          : elementLabels(node, kind, modelLabels);
        const trials = cells[node.varName] || [];
        // PsyNeuLink labels per port (#459): a picker per labelled port,
        // before the boxes. A label whose value doesn't fit is listed but
        // can't be chosen, with the reason.
        const portLabelLists = gridLabels(node, kind);
        const labelled = portLabelLists.map((l, p) => (l.length > 0 ? p : -1)).filter((p) => p >= 0);
        const offsets = node.sizes.map((_, p) => node.sizes.slice(0, p).reduce((a, b) => a + b, 0));
        const portShapeOf = (p: number) => [node.sizes[p] ?? 1];
        const choose = (t: number, p: number, label: string) => {
          setChoices((prev) => {
            const next = { ...prev };
            if (label) next[choiceKey(node.varName, t, p)] = label;
            else delete next[choiceKey(node.varName, t, p)];
            return next;
          });
          if (!label) return;
          const fit = checkLabel(label, portLabelLists[p], portShapeOf(p));
          if (!fit.ok) return;
          const numbers = (fit.value as unknown[]).map((v) => String(v));
          setCells((prev) => {
            const rows = (prev[node.varName] || []).map((r) => [...r]);
            if (rows[t]) numbers.forEach((v, i) => (rows[t][offsets[p] + i] = v));
            return { ...prev, [node.varName]: rows };
          });
        };
        const portOfBox = (i: number) => {
          let p = 0;
          while (p + 1 < offsets.length && i >= offsets[p + 1]) p++;
          return p;
        };
        return (
          <div key={node.varName} style={{ marginBottom: 10 }}>
            <div style={{ fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-body)", marginBottom: 3 }}>{node.name}</div>
            <table style={{ borderCollapse: "collapse" }}>
              <thead>
                {multi && (
                  <tr>
                    <th></th>
                    {labelled.map((p) => <th key={`l${p}`}></th>)}
                    {node.ports.map((port, p) => (
                      <th
                        key={port.name}
                        colSpan={node.sizes[p]}
                        data-testid={`learn-${kind}-${node.name}-port-${port.name}`}
                        style={{ fontSize: "var(--pnv-fs-10)", color: "var(--pnv-text-muted)", fontWeight: 500, fontFamily: "var(--pnv-font-mono)", padding: "0 4px", borderBottom: "1px solid var(--pnv-border-faint)" }}
                      >
                        {port.name}
                      </th>
                    ))}
                  </tr>
                )}
                <tr>
                  <th style={{ fontSize: "var(--pnv-fs-10)", color: "var(--pnv-text-faint)", padding: "0 4px" }}></th>
                  {labelled.map((p) => (
                    <th
                      key={`l${p}`}
                      data-tip="One of this port's PsyNeuLink labels, or numbers"
                      style={{ fontSize: "var(--pnv-fs-10)", color: "var(--pnv-text-faint)", fontWeight: 500, padding: "0 4px" }}
                    >
                      {multi ? `${node.ports[p]?.name ?? `port ${p}`} label` : "label"}
                    </th>
                  ))}
                  {labels.map((l, i) => (
                    <th key={i} style={{ fontSize: "var(--pnv-fs-10)", color: "var(--pnv-text-faint)", fontWeight: 500, padding: "0 4px" }}>{l}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {trials.map((trial, t) => (
                  <tr key={t}>
                    <td style={{ fontSize: "var(--pnv-fs-10)", color: "var(--pnv-text-faint)", padding: "0 4px" }}>{t + 1}</td>
                    {labelled.map((p) => (
                      <td key={`l${p}`} style={{ padding: 1 }}>
                        <select
                          data-testid={`learn-${kind}-${node.name}-${t}-label-${p}`}
                          aria-label={`${node.name}, trial ${t + 1}: label`}
                          value={choices[choiceKey(node.varName, t, p)] ?? ""}
                          disabled={disabled}
                          onChange={(e) => choose(t, p, e.target.value)}
                          style={{ fontFamily: "var(--pnv-font-mono)", fontSize: "var(--pnv-fs-11)" }}
                        >
                          <option value="">numbers</option>
                          {portLabelLists[p].map((l) => {
                            const fit = checkLabel(l.label, portLabelLists[p], portShapeOf(p));
                            return (
                              <option key={l.label} value={l.label} disabled={!fit.ok} title={fit.ok ? undefined : fit.error}>
                                {l.label}
                              </option>
                            );
                          })}
                        </select>
                      </td>
                    ))}
                    {trial.map((cell, i) => (
                      <td key={i} style={{ padding: 1 }}>
                        <input
                          type="text"
                          value={cell}
                          disabled={disabled}
                          readOnly={!!choices[choiceKey(node.varName, t, portOfBox(i))]}
                          data-testid={`learn-${kind}-${node.name}-${t}-${i}`}
                          onChange={(e) => {
                            const v = e.target.value;
                            setCells((prev) => {
                              const next = { ...prev };
                              const rows = (next[node.varName] || []).map((r) => [...r]);
                              if (rows[t]) rows[t][i] = v;
                              next[node.varName] = rows;
                              return next;
                            });
                          }}
                          style={{
                            width: 44,
                            fontSize: "var(--pnv-fs-12)",
                            textAlign: "center",
                            border: `1px solid ${isValidCell(cell) ? "var(--pnv-border-light)" : "var(--pnv-danger)"}`,
                            borderRadius: 3,
                            padding: "2px 2px",
                          }}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}

