/**
 * The one way a page action changes the model's code (#784).
 *
 * The server makes these changes to the file on disk and sends the new text
 * back, which replaces the text in the editor. So code typed and not saved has
 * to be in the file first, or it is lost from both. Deleting a node, drawing a
 * connection, adding a condition or a node each posted to the server on their
 * own, and left that out.
 *
 * Every edit made on the graph, in a menu or in the Inspector goes through
 * `editModel`:
 *
 * 1. Edits run one at a time, in the order they were made. What else can
 *    happen while one is out, and the rule for each, is in editQueue.ts.
 * 2. Code that isn't saved has to build. If it doesn't, the edit is refused
 *    with the reason, and nothing is written.
 * 3. That code becomes its own step in History and is written to the file; if
 *    it can't be, the edit is refused and the code stays in the editor.
 * 4. The edit is made and loaded as one step, so one Undo takes back the edit
 *    and leaves what was typed.
 * 5. Code typed while the edit was out is kept, on top of the edit. When both
 *    changed the same lines the edit is refused: the file is put back as it
 *    was, and the typed code stays.
 *
 * modelEditGuard.test.ts fails when a request that changes the code is sent
 * any other way.
 */

import { noteCodeReplaced, recordPendingCodeEdit } from "@/hooks/useUndoRedo";
import { useExternalChangeStore } from "@/stores/externalChangeStore";
import { useHistoryStore } from "@/stores/historyStore";
import { useModelStore } from "@/stores/modelStore";
import { checkpointEditor } from "@/utils/checkpoints";
import { asOneChange, noteEditMade, withTypedSince } from "@/utils/editorText";
import { inTurn } from "@/utils/editQueue";
import { rebuildGraphNow } from "@/utils/graphView";
import { recordAction } from "@/utils/history";
import { modelViewOptions } from "@/utils/showGraphLoadRequest";

/** The requests that change the model's code in its file. */
export type ModelEditRoute =
  | "/api/model/structural-change"
  | "/api/model/update-param"
  | "/api/model/update-function-type"
  | "/api/model/update-labels"
  | "/api/model/rename-port"
  | "/api/model/rename-node"
  | "/api/model/add-port"
  | "/api/model/remove-port"
  | "/api/model/convert";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Reply = any;

export interface ModelEditOptions {
  /** What History calls the edit, and what Undo says it takes back. */
  step: string;
  /** Runs just before the reply is loaded; a layout it returns is used instead of the reply's. */
  beforeLoad?: (reply: Reply) => unknown;
  /** The code as it should look while the edit is out, or null to leave it as it is. */
  meanwhile?: (source: string) => string | null;
  /** A newer edit with the same key takes the place of one still waiting its turn. */
  replaces?: string;
}

export type ModelEditResult =
  | { ok: true; reply: Reply }
  /** `replaced`: a newer edit took its place, so there is nothing to say. */
  /** `detail`: what else the server said, when it gave more than a reason (#806). */
  | { ok: false; reason: string; replaced?: boolean; detail?: Reply };

const NO_MODEL = "No model is open.";
const ANOTHER_MODEL = "Another model was opened first.";
const STOPPED = "you stopped waiting for it. If it was made after all, PsyNeuView asks before saving over it.";

/**
 * Put code that isn't saved in the file, so an edit is made to what the user
 * sees. Null when the edit can go ahead, else why it can't; the code in the
 * editor is never changed. It is about the model open now: when another is
 * opened before it is done, that one's code is left alone. Exported for an
 * edit made of several requests.
 */
export async function saveTypedCode(stop?: AbortSignal): Promise<string | null> {
  const model = useModelStore.getState().filePath;
  if (!model) return NO_MODEL;
  for (;;) {
    const { filePath, source, savedSource, lastGoodSource } = useModelStore.getState();
    if (filePath !== model) return ANOTHER_MODEL;
    if (source === savedSource) return null;
    // Usually the live preview has already built it, and there is nothing to wait for.
    if (lastGoodSource === source) break;
    const why = await rebuildGraphNow();
    stop?.throwIfAborted();
    if (useModelStore.getState().filePath !== model) return ANOTHER_MODEL;
    if (why) {
      return `The code in the editor isn't saved and can't be built as it stands: ${why.trim().replace(/[.:]$/, "")}. Fix it, then try again.`;
    }
    // Typed while it was being built: that has to build too.
    if (useModelStore.getState().source === source) break;
  }
  recordPendingCodeEdit();
  if (!(await useModelStore.getState().flushBuffer())) {
    return "The code in the editor isn't saved, and it couldn't be saved first. It is still in the editor.";
  }
  return null;
}

const TYPED_OVER = "You typed over the same lines while it was being made, so it wasn't made. What you typed is kept.";

/** Take an edit the server has made out of the file again. The code as it was, names kept beside it included (#632). */
async function takeBack(filePath: string, edited: string, before: string): Promise<boolean> {
  const { bundleOrigin } = useModelStore.getState();
  try {
    const resp = await fetch(bundleOrigin ? "/api/model/save-project" : "/api/model/save-source", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        file_path: filePath,
        source: before,
        ...(bundleOrigin ? { bundle_path: bundleOrigin } : { base_source: edited }),
        ...modelViewOptions(),
      }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

/** The edit as a step, also in the pause after an Undo, which is for the app's own rebuild (#391). */
function recordStep(step: string) {
  const history = useHistoryStore.getState();
  const holding = history.isRestoring;
  if (holding) history.setRestoring(false);
  try {
    recordAction(step);
  } finally {
    if (holding) history.setRestoring(true);
  }
}

/**
 * The request, without the file and the view. A function when it depends on
 * what the model holds: it is asked at the edit's turn, with the typed code built.
 */
type EditBody = Record<string, unknown> | (() => Record<string, unknown>);

/** Change the model's code: see the top of this file. */
export async function editModel(
  route: ModelEditRoute,
  body: EditBody,
  options: ModelEditOptions,
): Promise<ModelEditResult> {
  const { filePath } = useModelStore.getState();
  if (!filePath) return { ok: false, reason: NO_MODEL };
  const edit = await inTurn(options.step, (stop) => makeEdit(filePath, route, body, options, stop), {
    made: (result) => result.ok,
    key: options.replaces,
  });
  return edit ?? { ok: false, reason: "", replaced: true };
}

/** Makes the edit, or settles with the reason at once when it is no longer waited for. */
function makeEdit(
  filePath: string,
  route: ModelEditRoute,
  body: EditBody,
  options: ModelEditOptions,
  stop: AbortSignal,
): Promise<ModelEditResult> {
  const before = useModelStore.getState().source;
  const refuse = (reason: string): ModelEditResult => {
    // Typed while it was out, and its live preview was dropped: build it now.
    const now = useModelStore.getState();
    if (now.filePath === filePath && now.source !== before) void rebuildGraphNow();
    return { ok: false, reason };
  };
  return new Promise((resolve) => {
    stop.addEventListener("abort", () => resolve(refuse(STOPPED)), { once: true });
    sendEdit(filePath, route, body, options, stop).then(
      (result) => {
        if (!stop.aborted) resolve(result.ok ? result : { ...result, ...refuse(result.reason) });
      },
      (e) => {
        if (!stop.aborted) resolve(refuse((e as Error).message || String(e)));
      },
    );
  });
}

async function sendEdit(
  filePath: string,
  route: ModelEditRoute,
  body: EditBody,
  { step, beforeLoad, meanwhile }: ModelEditOptions,
  stop: AbortSignal,
): Promise<ModelEditResult> {
  const another = { ok: false as const, reason: ANOTHER_MODEL };
  if (useModelStore.getState().filePath !== filePath) return another;
  const refused = await saveTypedCode(stop);
  stop.throwIfAborted();
  if (refused) return { ok: false, reason: refused };
  if (useModelStore.getState().filePath !== filePath) return another;
  // Typed while that code was being saved: the edit is made to what was
  // saved, and the rest is put back on top of it below.
  const base = useModelStore.getState().savedSource ?? useModelStore.getState().source;
  const shown = useModelStore.getState().source === base ? meanwhile?.(base) ?? base : base;
  if (shown !== base) useModelStore.getState().setSource(shown);
  const putBack = () => {
    stop.removeEventListener("abort", putBack);
    const now = useModelStore.getState();
    if (shown !== base && now.filePath === filePath) now.setSource(withTypedSince(shown, now.source, base).text);
  };
  stop.addEventListener("abort", putBack, { once: true });

  let reply: Reply;
  try {
    const resp = await fetch(route, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // The model sent back is in the view shown (#252, #431).
      body: JSON.stringify({ file_path: filePath, ...modelViewOptions(), ...(typeof body === "function" ? body() : body) }),
      signal: stop,
    });
    reply = await resp.json().catch(() => null);
    stop.throwIfAborted();
    if (!resp.ok || !reply) {
      putBack();
      const detail = reply?.detail;
      const said = typeof detail === "string" ? detail : detail?.message ?? (detail && JSON.stringify(detail));
      return { ok: false, reason: said || `The server gave no answer it could use (${resp.status}).`, ...(typeof detail === "object" && detail && { detail }) };
    }
  } catch (e) {
    if (!stop.aborted) putBack();
    throw e;
  }

  // Both changed the same lines: what was typed stays, and the edit goes.
  const typedOver = () => {
    const now = useModelStore.getState();
    return now.filePath === filePath && typeof reply.source === "string" && withTypedSince(shown, now.source, reply.source).clash;
  };
  const refuseTypedOver = async (): Promise<ModelEditResult> => {
    putBack();
    if (await takeBack(filePath, reply.source, base)) return { ok: false, reason: TYPED_OVER };
    return {
      ok: false,
      reason: "You typed over the same lines while it was being made. What you typed is kept in the editor, but the file has the edit and couldn't be put back.",
    };
  };
  if (typedOver()) return refuseTypedOver();

  const store = useModelStore.getState();
  const ownLayout = store.filePath === filePath ? await beforeLoad?.(reply) : undefined;
  stop.throwIfAborted();
  if (typedOver()) return refuseTypedOver();
  stop.removeEventListener("abort", putBack);
  // Another model opened meanwhile: this one's file has the edit, and its graph isn't wanted.
  if (useModelStore.getState().filePath !== filePath) return { ok: true, reply };
  const typed = useModelStore.getState().source;
  const typedSince = typed !== shown && typeof reply.source === "string" && typed !== reply.source;
  if (typeof reply.source === "string") noteEditMade(reply.source);
  // One change to the editor: the cursor stays in what is being typed.
  asOneChange(() => {
    if (typeof reply.source === "string") store.setSource(reply.source);
    if (reply.model) {
      store.loadModelFromServer(reply.model, ownLayout ?? reply.layout, undefined, undefined, undefined, {
        step: typedSince ? "Edited the code" : step,
      });
    }
    recordStep(step);
    if (typedSince) {
      useModelStore.getState().setSource(withTypedSince(shown, typed, reply.source).text);
    }
  });
  if (typedSince) void rebuildGraphNow();
  return { ok: true, reply };
}

/**
 * Draw the graph again from what the page holds, after an edit was refused:
 * the canvas has already taken the node off, or drawn the arrow. The code
 * isn't read again, so nothing typed can be lost to it.
 */
export function putGraphBack(): void {
  const { nodes, edges, setNodes, setEdges } = useModelStore.getState();
  setNodes([...nodes]);
  setEdges([...edges]);
}

/**
 * Put another whole text in the place of the model's code, in the file and the
 * editor: Revert to Original, and taking back the conversion of `import *`
 * (#795). Code typed and not saved goes, which the caller asks about first
 * (`ReplaceCodeDialog`), but it isn't lost: it becomes its own step in
 * History, also when it can't be built, so one Undo brings it back.
 *
 * `send` asks the server for it. The server refuses when the file isn't what
 * the page last saw on disk (`base_source`), so a change made elsewhere isn't
 * lost either. It takes its turn as every edit does (editQueue.ts).
 */
export async function replaceCode(step: string, send: (filePath: string, baseSource: string) => Promise<Response>): Promise<ModelEditResult> {
  const { filePath } = useModelStore.getState();
  if (!filePath) return { ok: false, reason: NO_MODEL };
  const replace = async (stop: AbortSignal): Promise<ModelEditResult> => {
    try {
      if (useModelStore.getState().filePath !== filePath) return { ok: false, reason: "Another model was opened first." };
      const resp = await send(filePath, useModelStore.getState().savedSource);
      const reply: Reply = await resp.json().catch(() => null);
      const detail = reply?.detail;
      if (stop.aborted) return { ok: false, reason: STOPPED }; // given up on: the answer is dropped
      const here = useModelStore.getState().filePath === filePath;
      if (resp.status === 409 && typeof detail?.disk_source === "string") {
        // Changed on disk: ask, exactly as Save does.
        if (here) useExternalChangeStore.getState().setPending({ filePath, source: detail.disk_source, model: detail.disk_model });
        return { ok: false, reason: "The file changed on disk since it was opened here. Nothing was replaced." };
      }
      if (!resp.ok || typeof reply?.source !== "string") {
        const why = typeof detail === "string" ? detail : detail?.message ?? detail?.detail;
        return { ok: false, reason: why || `The server gave no answer it could use (${resp.status}).` };
      }
      if (!here) return { ok: true, reply };
      // Now, not before: what was typed while it was out is kept as well.
      void checkpointEditor("revert");
      recordPendingCodeEdit();
      noteCodeReplaced();
      const store = useModelStore.getState();
      store.setSource(reply.source);
      store.loadModelFromServer(reply.model, reply.layout, undefined, undefined, undefined, { step });
      recordStep(step);
      return { ok: true, reply };
    } catch (e) {
      return { ok: false, reason: (e as Error).message || String(e) };
    }
  };
  const stopped = (stop: AbortSignal) =>
    new Promise<ModelEditResult>((resolve) => stop.addEventListener("abort", () => resolve({ ok: false, reason: STOPPED }), { once: true }));
  const result = await inTurn(step, (stop) => Promise.race([replace(stop), stopped(stop)]), { made: (made) => made.ok });
  return result ?? { ok: false, reason: STOPPED };
}
