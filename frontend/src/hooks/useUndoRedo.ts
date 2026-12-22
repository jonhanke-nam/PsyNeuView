/**
 * Undo and redo, as actions the shortcut registry can own. (#1112)
 *
 * This was a `window` keydown listener that did its own key matching, its own
 * text-field exclusion, and its own deliberate override of CodeMirror. The
 * matching and the scoping now live in the registry — `scope: "codeEditorToo"`
 * is what encodes "yes, take Cmd+Z inside the editor too" — leaving this file
 * with only the part that was ever specific to undo.
 */

import { withBusy } from "@/stores/busyStore";
import { useModelStore, usesFlatPositions } from "@/stores/modelStore";
import { useGraphSettings } from "@/stores/graphSettingsStore";
import { useHistoryStore, type Snapshot } from "@/stores/historyStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { record } from "@/utils/activityLog";
import { afterEdits, editsOut, historyTurn } from "@/utils/editQueue";
import { asOneChange, textOfLastEdit, withTypedSince } from "@/utils/editorText";
import { recordAction } from "@/utils/history";
import { putBackSidecars, reloadSidecars } from "@/utils/checkpointSidecars";
import { putLayoutFile, setActiveVariant } from "@/utils/sidecarApi";
import { writeElementNames } from "@/utils/labels";
import { applyView, captureView, rebuildGraphNow, sameView } from "@/utils/graphView";
import { restoreRoutes } from "@/utils/arrowShapes";
import { onLibraryLayout } from "@/utils/libraryLayoutNow";
import { redoRefit, refitIsNewerThanTyping, undoRefit } from "@/utils/viewUndo";
import { noteViewFitted, noteViewRestoredByUndo } from "@/utils/viewFit";
import {
  continuingBurst,
  historyNoticeText,
  HISTORY_NOTICE_KEY,
  noteMove,
  NOTHING_MS,
  NOTICE_MS,
  reverseLabel,
  type Burst,
  type HistoryMoveOrigin,
} from "@/utils/historyNotice";

/**
 * Record the code in the editor as a step when History doesn't hold it yet
 * (#366): an edit still waiting for its preview. Nothing is recorded when the
 * current step already has this code, or when there is no history to add to.
 * `keepRedo` keeps the redo steps after it (#391), for Redo: the edit goes in
 * before them, so Undo after the Redo brings back what was typed.
 *
 * It records even while an Undo or Redo is putting a step back, when History
 * holds recording off for the app's own rebuild (#391, #922), not for what the
 * user typed meanwhile. A move puts its step's code in the editor before
 * anything else can run, so code that differs from the current step here was
 * typed.
 */
export function recordPendingCodeEdit(opts?: { keepRedo?: boolean }): void {
  const history = useHistoryStore.getState();
  const current = history.past[history.past.length - 1];
  if (!current) return;
  const { source, filePath } = useModelStore.getState();
  if (current.filePath && filePath && current.filePath !== filePath) return;
  if (current.source === source) return;
  const holding = history.isRestoring;
  if (holding) history.setRestoring(false);
  try {
    recordAction("Edited the code", opts?.keepRedo ? { keepRedo: true } : undefined);
  } finally {
    if (holding) history.setRestoring(true);
  }
}

let historyMoves = 0;
/** Undos and Redos putting their step back right now (#922). */
let restoresRunning = 0;

/**
 * How many times Undo or Redo has put back a step (#366). A live preview
 * sent before one describes code that is no longer in the editor, so the
 * editor drops its answer when this has changed since it was sent.
 */
export function historyMoveCount(): number {
  return historyMoves;
}

/** The whole of the code was replaced (#795): a live preview still out describes what went. */
export function noteCodeReplaced(): void {
  historyMoves++;
}

/**
 * Apply one step of history. `redo` picks the direction.
 *
 * An automatic re-fit of the canvas (#533) is undone first when it is the
 * last thing that happened: on the model step that is current, with the
 * view still as the re-fit left it (utils/viewUndo.ts). Otherwise the step
 * is History's, as before; a re-fit never stands between two model edits.
 */
export function applyHistoryStep(redo: boolean): Promise<void> {
  // While an edit is out, it is what Undo is for (#784; the rules are in editQueue.ts).
  return historyTurn(redo, (keepTyped) => (keepTyped ? moveUnderTyping(redo) : applyHistoryStepNow(redo)), () =>
    useNotificationStore.getState().addNotification(
      "info",
      redo ? "Nothing to redo: the edit wasn't made" : "Nothing to undo: the edit wasn't made, and your code is as it was",
      { key: HISTORY_NOTICE_KEY, durationMs: NOTICE_MS },
    ),
  );
}

/** A step of Undo or Redo under code typed after it was pressed: that stays on top, not saved (#784). */
async function moveUnderTyping(redo: boolean): Promise<void> {
  const { past } = useHistoryStore.getState();
  const { source: typed, setSource } = useModelStore.getState();
  // The typing may be a step on top of the edit's already: that one goes too.
  let steps = 1;
  if (!redo && typed !== textOfLastEdit() && past[past.length - 1]?.source === typed) {
    while (steps < past.length && past[past.length - steps].source === typed) steps++;
  }
  const before = past[past.length - steps]?.source;
  if (before === undefined || typed === before) return startMove(redo, 1, "step");
  const target = redo ? useHistoryStore.getState().future[0] : past[past.length - 1 - steps];
  if (target && withTypedSince(before, typed, target.source).clash) {
    useNotificationStore.getState().addNotification(
      "info",
      `Nothing ${redo ? "redone" : "undone"}: you have typed over the same lines since, and that is kept`,
      { key: HISTORY_NOTICE_KEY, durationMs: NOTICE_MS },
    );
    return;
  }
  let move: Promise<void> = Promise.resolve();
  // The step's code is put in at once, and its graph is built after.
  asOneChange(() => {
    // As the current step has it, or the move would take the typing as a step.
    setSource(past[past.length - 1].source);
    move = startMove(redo, steps, "step");
    setSource(withTypedSince(before, typed, useModelStore.getState().source).text);
  });
  await move;
  // The graph of the step with the typing kept: the Undo's own, not a step (#922).
  await rebuildGraphNow(undefined, { record: false });
}

function applyHistoryStepNow(redo: boolean): Promise<void> {
  if (!redo) {
    // Undo goes back in time order (#533): code typed after the re-fit is
    // newer and goes first (it is taken as a step, which leaves the re-fit
    // for the next press); code typed before it, its preview not landed yet,
    // waits until the re-fit is undone.
    if (!refitIsNewerThanTyping()) recordPendingCodeEdit();
    if (undoRefit()) {
      noteViewRestoredByUndo();
      showRefitNotice("undo");
      return Promise.resolve();
    }
  } else if (redoRefit()) {
    noteViewFitted();
    showRefitNotice("redo");
    return Promise.resolve();
  }
  return startMove(redo, 1, "step");
}

/** The notice for an undone or redone re-fit, with the way back (#533). */
function showRefitNotice(direction: "undo" | "redo") {
  record("edit", direction === "undo" ? "Undo: re-fit" : "Redo: re-fit");
  useNotificationStore.getState().addNotification(
    "info",
    direction === "undo" ? "Undid the re-fit: the graph is back where it was" : "Redid the re-fit",
    {
      key: HISTORY_NOTICE_KEY,
      durationMs: NOTICE_MS,
      action: {
        label: direction === "undo" ? "Redo" : "Undo",
        title: direction === "undo" ? "Redo re-fit" : "Undo re-fit",
        testId: "history-notice-reverse",
        onClick: () => void applyHistoryStep(direction === "undo"),
      },
    },
  );
}

/**
 * Go to History's step `index` (0 is the first, in past-then-future order):
 * undo or redo everything between here and there, as one action with one
 * notice ("Went back 20 steps, to Edit 37"). #1377.
 */
export function goToHistoryStep(index: number): Promise<void> {
  return goToStepAt(index, "jump");
}

/** The step at `index` now, whatever is added to History before its turn comes (#784). */
function goToStepAt(index: number, origin: HistoryMoveOrigin): Promise<void> {
  const at = () => [...useHistoryStore.getState().past, ...useHistoryStore.getState().future];
  const picked = at()[index];
  const waited = editsOut();
  return afterEdits("Going to that step", () => {
    let to = index;
    if (waited && picked) {
      // A save marks a step by putting a marked copy in its place.
      to = at().findIndex((s) => s === picked || (s.timestamp === picked.timestamp && s.description === picked.description));
      if (to < 0) {
        useNotificationStore.getState().addNotification(
          "info",
          "That step is no longer in History: an edit made since took its place",
          { key: HISTORY_NOTICE_KEY, durationMs: NOTICE_MS },
        );
        return Promise.resolve();
      }
    }
    const delta = to - (useHistoryStore.getState().past.length - 1);
    return delta === 0 ? Promise.resolve() : startMove(delta > 0, Math.abs(delta), origin);
  });
}

/** What a step is called in a notice; the first step is "the start". */
function stepName(step: Snapshot | undefined, first: boolean): string {
  if (first) return "the start";
  return step?.description || "an action";
}

/**
 * The one notice undo and redo share (#1377): a burst of steps is one
 * notice, replaced in place as the burst grows, with a button that takes
 * the whole burst back the other way.
 */
function showMoveNotice(b: Burst, single: string) {
  const { past } = useHistoryStore.getState();
  const target = stepName(past[past.length - 1], past.length === 1);
  const back = reverseLabel(b);
  const count = b.count;
  const redoBack = b.direction === "undo";
  useNotificationStore.getState().addNotification("info", historyNoticeText(b, target, single), {
    key: HISTORY_NOTICE_KEY,
    durationMs: NOTICE_MS,
    action: {
      label: back.label,
      title: back.title,
      testId: "history-notice-reverse",
      onClick: () => void moveInHistory(redoBack, count, "notice"),
    },
  });
}

/**
 * Undo (`redo` false) or redo `steps` steps, apply where that leaves the
 * model, and say so in the shared notice. `origin` says how it was asked
 * for: a ⌘Z or toolbar step joins the burst in progress; a History jump or
 * a notice's button is one action of its own.
 */
export function moveInHistory(redo: boolean, steps: number, origin: HistoryMoveOrigin): Promise<void> {
  if (!editsOut()) return afterEdits(redo ? "Redo" : "Undo", () => startMove(redo, steps, origin));
  // The step the button named, not that many steps from wherever the edit leaves it.
  const { past, future } = useHistoryStore.getState();
  const index = past.length - 1 + (redo ? steps : -steps);
  return goToStepAt(Math.min(past.length + future.length - 1, Math.max(0, index)), origin);
}

function startMove(redo: boolean, steps: number, origin: HistoryMoveOrigin): Promise<void> {
  // The wheel of patience covers the whole step, backend and page (#38).
  return withBusy(redo ? "redo" : "undo", moveInHistoryNow(redo, steps, origin));
}

async function moveInHistoryNow(redo: boolean, steps: number, origin: HistoryMoveOrigin): Promise<void> {
  // A code edit becomes a step only when its preview has rebuilt the model,
  // after the live-preview pause (1.5 s) and the build. Until then it is in
  // the editor but not in History, and ⌘Z there said "Nothing to undo" and
  // left the edit, or went back a step past it (#366). Take it as a step
  // first, so Undo takes back what was just typed. Redo would otherwise put
  // the next step over the typed text and lose it (#391): the edit goes in
  // before the redo steps, so Undo after the Redo brings it back.
  if (origin === "step") recordPendingCodeEdit({ keepRedo: redo });

  const history = useHistoryStore.getState();
  const notifications = useNotificationStore.getState();
  const direction = redo ? "redo" : "undo";
  const before = history.past.length;

  // What a single step's notice names: the step undone, or the step redone.
  const single = redo ? history.redoDescription() : history.undoDescription();
  // The steps this move crosses: undone, or redone.
  const crossed = redo
    ? history.future.slice(0, steps)
    : history.past.slice(Math.max(1, history.past.length - steps));
  const result = history.move(redo ? steps : -steps);
  if (!result) {
    // Holding ⌘Z past the start keeps the burst's notice; otherwise say so.
    if (!continuingBurst(direction, before)) {
      notifications.addNotification("info", redo ? "Nothing to redo" : "Nothing to undo", {
        key: HISTORY_NOTICE_KEY,
        durationMs: NOTHING_MS,
      });
    }
    return;
  }
  const snapshot = result.snapshot;
  record("edit", `${redo ? "Redo" : "Undo"}: ${single || "action"}`, { steps: result.moved, origin });
  const burst = noteMove(direction, result.moved, origin, before, useHistoryStore.getState().past.length);
  showMoveNotice(burst, single || "action");
  const addNotification = notifications.addNotification;

  if (!snapshot) return;

  // Never apply a snapshot belonging to a different model. The history is
  // cleared when a model is opened (#1091), so this should not trigger —
  // it is here because the failure it prevents is the alarming one: the
  // user believes they are editing one model and ends up in another.
  // Refusing loudly beats silently swapping the file under them.
  const currentPath = useModelStore.getState().filePath;
  if (snapshot.filePath && currentPath && snapshot.filePath !== currentPath) {
    addNotification(
      "error",
      "That undo step belongs to a different model, so it wasn't applied."
    );
    history.clear();
    return;
  }

  // Mark as restoring so pushSnapshot doesn't record this change. Counted, so
  // a second Undo still putting its step back keeps it on when this one ends.
  restoresRunning++;
  history.setRestoring(true);
  historyMoves++;

  try {
    // Restore state
    const store = useModelStore.getState();
    // A reshape that took the layout from Auto to Custom (#164): undoing it
    // goes back to Auto, redoing it to Custom. The nodes stay where the step
    // has them; Auto had laid them out so.
    if (crossed.some((s) => s.fromAuto)) store.setAutoLayout(!redo);
    // #607: the layout the step was taken on comes back on screen first,
    // Automatic or Custom and which custom layout, so its positions go to
    // that layout and an undo never changes a layout that isn't showing.
    // Only awaited when there is a file to write or another layout to show:
    // the step's code goes in at once otherwise (#784), before any typing.
    const shownBefore = { auto: store.autoLayout, active: store.sidecars?.activeLayout ?? null };
    const layoutWork = layoutWorkFor(crossed, redo, snapshot, snapshot.filePath || store.filePath);
    if (layoutWork) await layoutWork;
    store.setSource(snapshot.source);
    // The step's trial sets (#673), which only a build of its code would
    // otherwise bring back.
    if (snapshot.inputSets) useModelStore.setState({ inputSets: snapshot.inputSets });
    // The step's view, when it is not the one showing (#194): the settings
    // go back first, and the graph is rebuilt in that view below, as a
    // frame button rebuilds it. The step's own nodes would do for the
    // canvas, but the breadcrumb, the view menu and the frames' buttons
    // are worked out when the graph is built, and would still say the
    // view that was just undone.
    const viewChanged = snapshot.view !== undefined && !sameView(snapshot.view, captureView());
    if (viewChanged) applyView(snapshot.view!);
    // A compact step (#558) kept its code and positions but not its graph.
    // For it, as for a step from another view, the nodes on screen move to
    // where they were, and the graph is rebuilt from the code below.
    const rebuild = snapshot.compact || viewChanged;
    if (rebuild) {
      if (snapshot.positions && !store.autoLayout) store.applyLayoutPositions(snapshot.positions);
    } else {
      // Copies: the step's own nodes put on screen would move with the next
      // drag, and a later Undo to this step would put back the drag (#922).
      store.setNodes(snapshot.nodes.map((n) => ({ ...n, position: { ...n.position } })));
      store.setEdges(snapshot.edges);
    }
    // #607/#895: another layout came on screen (Automatic ↔ Custom, or another
    // custom layout), so every node moved: fit the view to it, as the switch
    // itself does, so the undone layout never lands off-screen.
    const shownNow = useModelStore.getState();
    if (shownNow.autoLayout !== shownBefore.auto || (shownNow.sidecars?.activeLayout ?? null) !== shownBefore.active) {
      useModelStore.setState((s) => ({ graphFitSeq: s.graphFitSeq + 1 }));
    }

    const filePath = snapshot.filePath || store.filePath;
    // A Restore of a version (#722) put the layout and element names back
    // too: undoing it puts back the files as they were, redoing it the
    // restored ones. Before the positions below, which then agree with them.
    const stashes = crossed.filter((s) => s.sidecarStash && s.sidecarStash.filePath === filePath);
    if (stashes.length) {
      const ordered = redo ? stashes : [...stashes].reverse();
      for (const s of ordered) await putBackSidecars(s.sidecarStash!.filePath, redo ? s.sidecarStash!.redo : s.sidecarStash!.undo);
      await reloadSidecars(filePath!, { positions: false });
    }
    // Element names given in the Inspector (#827): the file as it was before
    // the oldest step undone, or after the newest step redone.
    const named = crossed.filter((s) => s.elementNames && s.elementNames.filePath === filePath);
    if (named.length) {
      const byTime = [...named].sort((a, b) => a.timestamp - b.timestamp);
      const names = redo ? byTime[byTime.length - 1].elementNames!.after : byTime[0].elementNames!.before;
      const written = await writeElementNames(filePath!, names);
      if (written === null) addNotification("error", "The element names couldn't be put back in their file.");
    }
    if (filePath) {
      // The layout sidecar is written, as a node move is when it is made.
      // Not for a step taken in Automatic (#607): its positions are the
      // automatic style's, and writing them would overwrite the custom layout.
      // #993: never into the Library layout, whose file already holds what
      // it shows; an Undo back onto it only shows it.
      if (snapshot.positions && !snapshot.layout?.auto && !onLibraryLayout()) {
        // Under the key of the view the positions belong to (#226), as a node
        // move saves them (#719): the flattened and PyTorch views have their
        // own, so an Undo there leaves the nested view's saved layout alone.
        // The step's view is the one set now — applyView ran above. Cluster
        // frames are rebuilt on every load and never saved (#697).
        const positions = Object.fromEntries(
          Object.entries(snapshot.positions).filter(([key]) => !key.startsWith("cluster::")),
        );
        await fetch("/api/model/save-layout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            usesFlatPositions()
              ? { file_path: filePath, flatPositions: positions }
              : { file_path: filePath, positions },
          ),
        }).catch(() => {});
      }

      // The .py file is not (#1349). Undo changes the model in PsyNeuView;
      // the file on disk stays as it was until you save, so undoing past a
      // save leaves the model unsaved, and writing it is always your choice
      // (Save, or History's "Revert the file to this save"). Undo used to
      // write the restored text here while still showing it as unsaved, so
      // the next Save found the file "changed on disk" and asked about a
      // change PsyNeuView had made itself.
      //
      // Instead the restored text is previewed, as typing is (#1029): Run
      // and Learn use the preview copy, so they run what you see.
      await previewRestored(filePath, snapshot.source, rebuild ? snapshot.positions ?? {} : undefined);
    }
    // The arrows as the step had them (#164), saved as a reshape is. A step
    // rebuilt in another view, or a compact one, gets them from the layout
    // file with its graph.
    // Shown, not saved, on the Library layout (#993).
    if (!rebuild && snapshot.edgeRoutes) restoreRoutes(snapshot.edgeRoutes, onLibraryLayout() ? null : filePath);
  } finally {
    // Recording is back the moment the step is in place (#922). The loads
    // made above knew they were made by the restore and record nothing, so
    // there is no pause to wait out: whatever the user does next is a step.
    restoresRunning--;
    if (restoresRunning === 0) history.setRestoring(false);
  }
}

/**
 * Build the restored text from the private preview copy, never the user's file.
 *
 * `rebuild` is given for a compact step (#558), which has no graph of its
 * own, and for a step made in another view (#194), whose graph has to be
 * built in that view: the graph is built from the step's code even when that
 * code is what is on disk, and then laid out at the step's positions.
 */
async function previewRestored(
  filePath: string,
  source: string,
  rebuild?: Record<string, { x: number; y: number }>,
): Promise<void> {
  const now = useModelStore.getState();
  const onDisk = source === now.savedSource;
  if (onDisk) {
    // Back to what is on disk: run the file itself again.
    if (now.previewPath) useModelStore.setState({ previewPath: null });
    if (!rebuild) return;
    // The file itself, with its layout and labels, in the view now set.
    if ((await rebuildGraphNow()) !== null) return;
    if (!useModelStore.getState().autoLayout) useModelStore.getState().applyLayoutPositions(rebuild);
    return;
  }
  try {
    const gs = useGraphSettings.getState();
    const resp = await fetch("/api/model/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // The view too (#194): a flattened step is rebuilt flattened.
      body: JSON.stringify({ file_path: filePath, source, flat: gs.flat, pytorch: gs.pytorch }),
    });
    if (!resp.ok) return;
    const data = await resp.json();
    // Another undo, an edit or a different model since: this answer is stale.
    const after = useModelStore.getState();
    if (after.filePath !== filePath || after.source !== source) return;
    if (after.savedSource === source && !onDisk) return;
    after.applyPreviewModel(data.model, data.preview_path, source);
    // The code on disk, rebuilt: the graph, but the file itself is what runs.
    if (onDisk) useModelStore.setState({ previewPath: null });
    if (rebuild && !useModelStore.getState().autoLayout) useModelStore.getState().applyLayoutPositions(rebuild);
  } catch {
    // The graph from the snapshot stays; the next edit previews again.
  }
}

/**
 * Put the layout a step was taken on back on screen (#607): Automatic or
 * Custom, and which custom layout, after putting back the custom layouts
 * made, named or deleted in the steps crossed. A step from before #607 says
 * nothing, and leaves the layout as it is. Returns a promise only when there
 * is something to wait for (a file to write, another layout to show);
 * switching between Automatic and Custom alone is done at once.
 */
function layoutWorkFor(crossed: Snapshot[], redo: boolean, step: Snapshot, filePath: string | null): Promise<void> | null {
  const target = step.layout;
  const files = crossed.some((s) => s.layoutFiles && s.layoutFiles.filePath === filePath);
  const store = useModelStore.getState();
  const otherLayout =
    !!target && !target.auto && !!target.active && !!filePath && !!store.sidecars && store.sidecars.activeLayout !== target.active;
  if (!files && !otherLayout) {
    if (target && store.autoLayout !== target.auto) store.setAutoLayout(target.auto);
    return null;
  }
  return (async () => {
    if (files) await putBackLayoutFiles(crossed, redo, filePath);
    if (otherLayout && useModelStore.getState().sidecars?.activeLayout !== target!.active) {
      try {
        await setActiveVariant(filePath!, "layout", target!.active!);
        await useModelStore.getState().refreshSidecars();
      } catch {
        // The layout is gone (deleted outside PsyNeuView): the positions go to the one showing.
      }
    }
    if (target && useModelStore.getState().autoLayout !== target.auto) useModelStore.getState().setAutoLayout(target.auto);
  })();
}

/**
 * Custom layouts made, named or deleted in the steps crossed (#607): undo
 * puts each file back as it was before the oldest step, redo as it was after
 * the newest.
 */
async function putBackLayoutFiles(crossed: Snapshot[], redo: boolean, filePath: string | null): Promise<void> {
  const steps = crossed.filter((s) => s.layoutFiles && s.layoutFiles.filePath === filePath);
  if (!steps.length || !filePath) return;
  const ordered = redo ? steps : [...steps].reverse();
  const files: Record<string, string | null> = {};
  for (const s of ordered) Object.assign(files, redo ? s.layoutFiles!.after : s.layoutFiles!.before);
  for (const [token, content] of Object.entries(files)) {
    try {
      await putLayoutFile(filePath, token, content);
    } catch {
      useNotificationStore.getState().addNotification("error", "A custom layout couldn't be put back in its file.");
    }
  }
  await useModelStore.getState().refreshSidecars();
}
