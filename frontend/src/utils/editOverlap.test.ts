/**
 * Everything that can overlap an edit (#784): one test or more for each rule
 * at the top of editQueue.ts. The server's replies are held and let go by
 * hand, so the order is the test's and not the computer's speed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { currentAutosaveInputs } from "@/hooks/useAutosave";
import { applyHistoryStep, goToHistoryStep, moveInHistory } from "@/hooks/useUndoRedo";
import { useHistoryStore } from "@/stores/historyStore";
import { useModelStore } from "@/stores/modelStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { afterEdits, editsOut, noteTyped, onEditsDone, SAY_AFTER_MS, stopWaiting, WAITING_KEY } from "./editQueue";
import { rebuildGraph } from "./graphView";
import { editModel } from "./modelEdit";
import { revertToSave } from "./revertToSave";
import { SAVE_EVENT, type SaveRequestDetail } from "./saveRequest";

const SAVED = "a = 1\nb = 2\n";
const TYPED = `${SAVED}typed = 3\n`;
const model = { compositions: [{ kind: "composition", varName: "comp", name: "comp", nodes: [], projections: [] }], lineMap: {} };

let file = "";
let asked: string[] = [];
/** Replies held back, by route, in the order they were asked for. */
let held: Record<string, (() => void)[]> = {};
let holding: string[] = [];

/** An edit adds its action as a line; "refused" is refused. */
function serve() {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { body?: string }) => {
    const body = JSON.parse(init?.body ?? "{}");
    const route = url.replace("/api/model/", "");
    if (!route.startsWith("sidecars")) asked.push(route);
    const answer = (status: number, data: unknown) => ({
      ok: status === 200, status, statusText: "", json: async () => data, text: async () => JSON.stringify(data),
    });
    let reply = answer(200, {});
    if (route === "preview") reply = answer(200, { preview_path: "/p.py", model });
    if (route === "load") reply = answer(200, { model, layout: {}, source: file });
    if (route === "save-source") {
      file = body.source;
      reply = answer(200, { model, layout: {}, source: file });
    }
    if (route === "structural-change") {
      if (body.changes.action === "refused") reply = answer(400, { detail: "no such node" });
      else {
        file += `${body.changes.action} = 0\n`;
        reply = answer(200, { model, layout: {}, source: file });
      }
    }
    if (holding.includes(route)) await new Promise<void>((r) => (held[route] ??= []).push(r));
    return reply;
  }));
}
/** Hold the replies to `route` until `letGo`. */
const hold = (route = "structural-change") => void holding.push(route);
function letGo() {
  holding = [];
  for (const route of Object.keys(held)) for (const r of held[route].splice(0)) r();
}
const out = (route = "structural-change", n = 1) => vi.waitFor(() => expect(held[route]?.length).toBe(n));

const code = () => useModelStore.getState().source;
const type = (text: string) => {
  useModelStore.getState().setSource(text);
  noteTyped();
};
const edit = (action: string, replaces?: string) =>
  editModel("/api/model/structural-change", { changes: { action } }, { step: `Added ${action}`, replaces });
const undo = () => applyHistoryStep(false);
const redo = () => applyHistoryStep(true);
const said = () => useNotificationStore.getState().notifications.map((n) => n.message).join("\n");
const steps = () => useHistoryStore.getState().past.map((s) => s.source);
/** Let go, and wait for all of it. */
async function settle(...all: Promise<unknown>[]) {
  letGo();
  await Promise.all(all);
  await new Promise((r) => setTimeout(r, 5));
}

beforeEach(async () => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
    clear: () => kept.clear(),
  });
  vi.stubGlobal("window", new EventTarget());
  file = SAVED;
  asked = [];
  held = {};
  holding = [];
  serve();
  useHistoryStore.getState().clear();
  useHistoryStore.setState({ isRestoring: false, batchWindowMs: 0 });
  useNotificationStore.setState({ notifications: [] });
  useModelStore.getState().setFilePath("/m.py");
  useModelStore.getState().setSource(SAVED);
  useModelStore.getState().loadModelFromServer(model, {});
  await new Promise((r) => setTimeout(r, 5));
});
afterEach(() => vi.useRealTimers());

describe("Undo and Redo while an edit is out", () => {
  it("undoes nothing, and says so, when its lines were typed over after it was pressed", async () => {
    hold();
    const x = edit("x");
    await out();
    const back = undo();
    const y = edit("y");
    letGo();
    await x;
    type(code().replace("x = 0", "x = 7"));
    await settle(back, y);
    expect(code()).toContain("x = 7");
    expect(code()).not.toContain("x = 0");
    expect(said()).toContain("you have typed over the same lines since");
  });

  it.each(["preview", "save-source", "structural-change"])("held at %s: Undo takes back the edit and leaves the typed code", async (route) => {
    hold(route);
    type(TYPED);
    const x = edit("x");
    await out(route);
    const u = undo();
    expect(code()).toBe(TYPED);
    await settle(x, u);
    expect(code()).toBe(TYPED);
    expect(file).toBe(`${TYPED}x = 0\n`);
    await redo();
    expect(code()).toBe(`${TYPED}x = 0\n`);
  });

  it("the edit refused: Undo takes back nothing, says so, and the next one goes to the typed code", async () => {
    hold();
    type(TYPED);
    const x = edit("refused");
    await out();
    const u = undo();
    await settle(x, u);
    expect(code()).toBe(TYPED);
    expect(said()).toContain("Nothing to undo: the edit wasn't made, and your code is as it was");
    await undo();
    expect(code()).toBe(SAVED);
  });

  it("the edit refused, then Undo and Redo: both do nothing", async () => {
    await edit("w");
    type(`${file}typed = 3\n`);
    await undo();
    hold();
    const x = edit("refused");
    await out();
    const before = code();
    const [u, r] = [undo(), redo()];
    await settle(x, u, r);
    expect(code()).toBe(before);
  });

  it("Undo, then Redo: the edit is there", async () => {
    hold();
    type(TYPED);
    const x = edit("x");
    await out();
    await settle(x, undo(), redo());
    expect(code()).toBe(`${TYPED}x = 0\n`);
  });

  it("Redo alone: an edit made leaves nothing to redo; one refused leaves what there was", async () => {
    type(TYPED);
    await edit("w");
    await undo();
    expect(code()).toBe(TYPED);
    hold();
    const no = edit("refused");
    await out();
    await settle(no, redo());
    expect(code()).toBe(`${TYPED}w = 0\n`);
    await undo();
    hold();
    const x = edit("x");
    await out("structural-change");
    const now = redo();
    await settle(x, now);
    expect(code()).toBe(`${TYPED}x = 0\n`);
    expect(said()).toContain("Nothing to redo");
  });

  it("a step picked in History is the step gone to, with the edit in between", async () => {
    type(TYPED);
    await edit("w");
    const index = useHistoryStore.getState().past.findIndex((s) => s.source === TYPED);
    hold();
    const x = edit("x");
    await out();
    await settle(x, goToHistoryStep(index));
    expect(code()).toBe(TYPED);
  });

  it("a step picked that the edit did away with is gone, and it says so", async () => {
    await edit("w");
    await undo();
    const after = useHistoryStore.getState().past.length;
    hold();
    const x = edit("x");
    await out();
    await settle(x, goToHistoryStep(after));
    expect(code()).toBe(`${SAVED}x = 0\n`);
    expect(said()).toContain("That step is no longer in History");
  });

  it("the Undo button of a notice goes to the step it was about", async () => {
    await edit("v");
    await edit("w");
    hold();
    const x = edit("x");
    await out();
    await settle(x, moveInHistory(false, 1, "notice"));
    expect(code()).toBe(`${SAVED}v = 0\n`);
  });
});

describe("a second edit", () => {
  it("is made to what the first one left; two Undos take back both and leave the typed code", async () => {
    hold();
    type(TYPED);
    const x = edit("x");
    await out();
    const y = edit("y");
    const u = [undo(), undo()];
    await settle(x, y, ...u);
    expect(file).toBe(`${TYPED}x = 0\ny = 0\n`);
    expect(code()).toBe(TYPED);
  });

  it("refused, with one Undo: the first stays", async () => {
    hold();
    const x = edit("x");
    await out();
    await settle(x, edit("refused"), undo());
    expect(code()).toBe(`${SAVED}x = 0\n`);
  });

  it("asked for after Undo: made after it", async () => {
    hold();
    type(TYPED);
    const x = edit("x");
    await out();
    const u = undo();
    const y = edit("y");
    await settle(x, u, y);
    expect(code()).toBe(`${TYPED}y = 0\n`);
    expect(file).toBe(code());
  });

  it("asked for while an Undo's own rebuild is out: made to the code it put back", async () => {
    type(TYPED);
    await edit("w");
    hold("preview");
    const u = undo();
    await out("preview");
    const x = edit("x");
    await new Promise((r) => setTimeout(r, 5));
    expect(asked.filter((r) => r === "structural-change").length).toBe(1);
    await settle(u, x);
    expect(code()).toBe(`${TYPED}x = 0\n`);
  });

  it("the same field again takes the place of the one waiting, and one Undo is for it", async () => {
    hold();
    type(TYPED);
    const x = edit("x");
    await out();
    const [one, two] = [edit("one", "gain"), edit("two", "gain")];
    await settle(x, one, two, undo());
    expect(await one).toMatchObject({ ok: false, replaced: true });
    expect(file).toBe(`${TYPED}x = 0\ntwo = 0\n`);
    expect(code()).toBe(`${TYPED}x = 0\n`);
  });

  it("the same field again after an Undo doesn't: the Undo is for the first", async () => {
    hold();
    const x = edit("x");
    await out();
    const one = edit("one", "gain");
    const u = undo();
    const two = edit("two", "gain");
    await settle(x, one, u, two);
    expect(code()).toBe(`${SAVED}x = 0\ntwo = 0\n`);
  });
});

describe("typing while an edit is out", () => {
  it("one Undo takes back what was typed since, the next the edit", async () => {
    hold();
    type(TYPED);
    const x = edit("x");
    await out();
    type(`top = 0\n${TYPED}`);
    await settle(x, undo());
    expect(code()).toBe(`${TYPED}x = 0\n`);
    await undo();
    expect(code()).toBe(TYPED);
  });

  it("after Undo was pressed: the edit is taken back, and what was typed stays, also after a Redo", async () => {
    hold();
    type(TYPED);
    const x = edit("x");
    await out();
    const u = undo();
    type(`top = 0\n${TYPED}`);
    await settle(x, u);
    expect(code()).toBe(`top = 0\n${TYPED}`);
    hold();
    const y = edit("y");
    await out();
    const both = [undo(), redo()];
    type(`more = 0\n${code()}`);
    await settle(y, ...both);
    expect(code()).toBe(`more = 0\ntop = 0\n${TYPED}y = 0\n`);
  });

  it("the edit refused: what was typed stays, is built, and one Undo takes it back", async () => {
    hold();
    const x = edit("refused");
    await out();
    type(TYPED);
    await settle(x);
    expect(code()).toBe(TYPED);
    expect(asked).toContain("preview");
    await undo();
    expect(code()).toBe(SAVED);
  });

  it("the edit refused, with Undo pressed after the typing: the typing is taken back", async () => {
    hold();
    const x = edit("refused");
    await out();
    type(TYPED);
    await settle(x, undo());
    expect(code()).toBe(SAVED);
    expect(said()).not.toContain("Nothing to undo");
  });

  it("goes in before an edit still waiting", async () => {
    hold();
    const x = edit("x");
    await out();
    const y = edit("y");
    type(`top = 0\n${SAVED}`);
    await settle(x, y);
    expect(code()).toBe(`top = 0\n${SAVED}x = 0\ny = 0\n`);
    expect(file).toBe(code());
    expect(steps().slice(-3)).toEqual([`${SAVED}x = 0\n`, `top = 0\n${SAVED}x = 0\n`, code()]);
  });
});

describe("saves, views and outside changes while an edit is out", () => {
  it("what comes after the edits sees the edit; an edit asked for later waits for it", async () => {
    hold();
    const x = edit("x");
    await out();
    let saw = "";
    let done = () => {};
    const save = afterEdits("Save", () => {
      saw = code();
      return new Promise<void>((r) => (done = r));
    });
    const y = edit("y");
    letGo();
    await x;
    await vi.waitFor(() => expect(saw).toBe(`${SAVED}x = 0\n`));
    await new Promise((r) => setTimeout(r, 5));
    expect(file).not.toContain("y = 0");
    done();
    await settle(save, y);
    expect(file).toBe(`${SAVED}x = 0\ny = 0\n`);
  });

  it("an edit waits for a save that was already being made", async () => {
    let done = () => {};
    const save = afterEdits("Save", () => new Promise<void>((r) => (done = r)));
    const x = edit("x");
    await new Promise((r) => setTimeout(r, 5));
    expect(asked).not.toContain("structural-change");
    done();
    await settle(save, x);
    expect(file).toBe(`${SAVED}x = 0\n`);
  });

  it("autosave holds off until no edit is out, and is told when", async () => {
    hold();
    expect(currentAutosaveInputs().saving).toBe(false);
    const told = vi.fn(() => expect(editsOut()).toBe(false));
    const off = onEditsDone(told);
    const all = [edit("x"), edit("refused")];
    await out();
    expect(currentAutosaveInputs().saving).toBe(true);
    await settle(...all);
    expect(told).toHaveBeenCalledOnce();
    expect(currentAutosaveInputs().saving).toBe(false);
    off();
  });

  it("another view isn't read until the edit is done", async () => {
    hold();
    const x = edit("x");
    await out();
    const view = rebuildGraph();
    await new Promise((r) => setTimeout(r, 5));
    expect(asked).not.toContain("load");
    await settle(x, view);
    expect(asked[asked.length - 1]).toBe("load");
    expect(code()).toBe(`${SAVED}x = 0\n`);
  });

  it.each([["made", "x", `${SAVED}w = 0\nx = 0\n`], ["refused", "refused", `${SAVED}w = 0\n`]])(
    "Revert the file to a save, the edit %s: the file is as it was saved, and one Undo brings back the code before it",
    async (_name, action, before) => {
      // The editor's one save routine, as far as a revert needs it.
      window.addEventListener(SAVE_EVENT, (e) => {
        const d = (e as CustomEvent<SaveRequestDetail>).detail;
        d.accepted = true;
        const save = async () => {
          await fetch("/api/model/save-source", { method: "POST", body: JSON.stringify({ source: d.source }) });
          useModelStore.setState({ savedSource: d.source });
          d.done?.();
        };
        void (d.inTurn ? save() : afterEdits("Save", save));
      });
      const saved = useHistoryStore.getState().past[0];
      await edit("w");
      hold();
      const x = edit(action);
      await out();
      const revert = revertToSave({ snapshot: saved, mark: { at: Date.now(), kind: "manual" } });
      expect(file).not.toBe(SAVED);
      await settle(x, revert);
      expect(await revert).toBe(true);
      expect(file).toBe(SAVED);
      expect(code()).toBe(SAVED);
      await undo();
      expect(code()).toBe(before);
    },
  );
});

describe("an edit that gets no reply", () => {
  it("says what waits for it; Stop waiting refuses the edit, and Undo leaves the typed code", async () => {
    hold();
    type(TYPED);
    const x = edit("x");
    await out();
    vi.useFakeTimers();
    const u = undo();
    const y = edit("y");
    await vi.advanceTimersByTimeAsync(SAY_AFTER_MS);
    const notice = useNotificationStore.getState().notifications.find((n) => n.key === WAITING_KEY)!;
    expect(notice.message).toMatch(/“Added x” isn't done yet\. .* is waiting for it\./);
    vi.useRealTimers();
    const [late] = held["structural-change"].splice(0);
    holding = [];
    notice.action!.onClick();
    expect(await x).toMatchObject({ ok: false, reason: expect.stringContaining("stopped waiting") });
    await u;
    expect(code()).toBe(TYPED);
    expect((await y).ok).toBe(true);
    const after = code();
    // Its reply comes after all: nothing on screen changes.
    late();
    await new Promise((r) => setTimeout(r, 5));
    expect(code()).toBe(after);
    expect(useNotificationStore.getState().notifications.some((n) => n.key === WAITING_KEY)).toBe(false);
    expect(editsOut()).toBe(false);
  });

  it("the code shown meanwhile is put back at once", async () => {
    hold();
    const x = editModel("/api/model/structural-change", { changes: { action: "x" } }, { step: "x", meanwhile: () => "soon" });
    await out();
    expect(code()).toBe("soon");
    stopWaiting();
    await x;
    expect(code()).toBe(SAVED);
  });

  it("the check that typed code builds gets none either: the same, and nothing is written", async () => {
    hold("preview");
    type(TYPED);
    const x = edit("x");
    await out("preview");
    const u = undo();
    stopWaiting();
    await Promise.all([x, u]);
    await settle();
    expect(code()).toBe(TYPED);
    expect(file).toBe(SAVED);
  });
});
