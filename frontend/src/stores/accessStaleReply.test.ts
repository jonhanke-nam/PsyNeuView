/**
 * The model lock and the diary: an older reply never undoes a newer choice (#795).
 *
 * Both are asked for more than once while their controls work: the lock after
 * every save, the diary when the page starts and when an entry finds it
 * stopped. The answers may come back in any order. A lock left showing the old
 * state is wrong about what can be edited; a diary shown as paused or stopped
 * records nothing, because the page stops sending entries. The replies are
 * released by hand here, as in settingsStaleReply.test.ts (#774).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDiaryStore } from "./diaryStore";
import { useEditLockStore } from "./editLockStore";
import { usePnlSourceStore } from "./pnlSourceStore";

interface Held {
  key: string;
  answer: (body: unknown, status?: number) => void;
}
let held: Held[] = [];

beforeEach(() => {
  held = [];
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((resolve) => {
      held.push({
        key: `${(init?.method ?? "GET").toUpperCase()} ${String(input).split("?")[0]}`,
        answer: (body, status = 200) => resolve(new Response(JSON.stringify(body), { status })),
      });
    }));
});
afterEach(() => vi.unstubAllGlobals());

/** The oldest request for `key` still waiting for an answer, once it is sent. */
async function next(key: string): Promise<Held> {
  return vi.waitFor(() => {
    const i = held.findIndex((h) => h.key === key);
    if (i < 0) throw new Error(`${key} wasn't asked; waiting: ${held.map((h) => h.key).join(", ") || "none"}`);
    return held.splice(i, 1)[0];
  });
}
/** Answer whatever is still asked for `key` with what the server holds now. */
async function settle(key: string, body: unknown) {
  for (let i = 0; i < 5; i++) {
    for (const h of held.filter((x) => x.key === key)) h.answer(body);
    held = held.filter((x) => x.key !== key);
    await new Promise((r) => setTimeout(r, 0));
  }
}

const session = (paused: boolean) => ({
  available: true, folder: "/diary",
  active: { id: "s1", title: "Stroop", theme: null, started_at: 1, paused, entries: 2 },
});
const source = (editable: boolean) => ({ owned: true, editable, kind: "local", root: "/pnl" });

/** Each choice: what it is asked and told through, and what is shown. */
const choices = [
  {
    name: "the model lock",
    read: "GET /api/model/edit-mode",
    set: { on: "POST /api/model/edit-mode", off: "POST /api/model/edit-mode" },
    on: { mode: "viewOnly", rule: "lock" },
    off: { mode: "editable" },
    start: () => useEditLockStore.setState({ filePath: "/m.py", mode: "editable", rule: null }),
    load: () => useEditLockStore.getState().recheck(),
    change: (on: boolean) => useEditLockStore.getState().setMode(on ? "viewOnly" : "editable"),
    shown: () => useEditLockStore.getState().mode === "viewOnly",
  },
  {
    name: "whether your PsyNeuLink checkout can be edited",
    read: "POST /api/model/pnl-source",
    set: { on: "POST /api/model/pnl-source/protect", off: "POST /api/model/pnl-source/protect" },
    on: source(false),
    off: source(true),
    start: () => usePnlSourceStore.setState({ filePath: "/pnl/m.py", status: source(true) as never }),
    load: () => usePnlSourceStore.getState().recheck(),
    change: (on: boolean) => usePnlSourceStore.getState().setProtected(on),
    shown: () => usePnlSourceStore.getState().status?.editable === false,
  },
  {
    name: "the diary's pause",
    read: "GET /api/diary",
    set: { on: "POST /api/diary/pause", off: "POST /api/diary/resume" },
    on: session(true),
    off: session(false),
    start: () => useDiaryStore.setState({ loaded: true, available: true, active: session(false).active }),
    load: () => useDiaryStore.getState().load(),
    change: (on: boolean) => (on ? useDiaryStore.getState().pause() : useDiaryStore.getState().resume()),
    shown: () => useDiaryStore.getState().active?.paused === true,
  },
];

for (const c of choices) describe(`${c.name}: an older reply never undoes a newer choice (#795)`, () => {
  beforeEach(() => c.start());

  it("a read sent before the change, answered after it", async () => {
    const reading = c.load();
    const read = await next(c.read);
    const changing = c.change(true);
    (await next(c.set.on)).answer(c.on);
    await changing;
    expect(c.shown()).toBe(true);
    read.answer(c.off);
    await reading;
    expect(c.shown()).toBe(true);
  });

  it("a read sent while the change is out, answered after it with the value from before", async () => {
    const changing = c.change(true);
    const save = await next(c.set.on);
    const reading = c.load();
    const read = await next(c.read);
    save.answer(c.on);
    await changing;
    read.answer(c.off);
    await reading;
    expect(c.shown()).toBe(true);
  });

  it("two changes, the first one's reply last", async () => {
    const first = c.change(true);
    const firstSave = await next(c.set.on);
    const second = c.change(false);
    const secondSave = await next(c.set.off);
    secondSave.answer(c.off);
    await second;
    expect(c.shown()).toBe(false);
    firstSave.answer(c.on);
    await first;
    expect(c.shown()).toBe(false);
    await settle(c.read, c.off);
    expect(c.shown()).toBe(false);
  });

  it("two reads, the first one's reply last", async () => {
    const first = c.load();
    const old = await next(c.read);
    const second = c.load();
    (await next(c.read)).answer(c.on);
    await second;
    expect(c.shown()).toBe(true);
    old.answer(c.off);
    await first;
    expect(c.shown()).toBe(true);
  });

  it("two reads, the second unanswered: the first is shown", async () => {
    const first = c.load();
    const old = await next(c.read);
    const second = c.load();
    (await next(c.read)).answer({ detail: "busy" }, 500);
    await second;
    old.answer(c.on);
    await first;
    expect(c.shown()).toBe(true);
  });

  it("a second change refused while the first is out ends on what the server holds", async () => {
    for (const firstLast of [true, false]) {
      c.start();
      const first = c.change(true);
      const firstSave = await next(c.set.on);
      const second = Promise.resolve(c.change(false)).catch(() => {});
      const secondSave = await next(c.set.off);
      const answers = [() => firstSave.answer(c.on), () => secondSave.answer({ detail: "no" }, 500)];
      if (firstLast) answers.reverse();
      for (const a of answers) {
        a();
        await new Promise((r) => setTimeout(r, 0));
      }
      await Promise.all([first, second]);
      await settle(c.read, c.on);
      expect(c.shown(), firstLast ? "the first answers last" : "the refusal answers last").toBe(true);
    }
  });

  it("a read with no change in between is shown", async () => {
    const reading = c.load();
    (await next(c.read)).answer(c.on);
    await reading;
    expect(c.shown()).toBe(true);
  });
});

describe("the diary records what it shows (#795)", () => {
  it("a session started before the page's first answer came is still recorded", async () => {
    useDiaryStore.setState({ loaded: false, available: true, active: null });
    const loading = useDiaryStore.getState().load();
    const read = await next("GET /api/diary");
    const starting = useDiaryStore.getState().start("Stroop");
    (await next("POST /api/diary/start")).answer(session(false));
    await starting;
    read.answer({ available: true, folder: "/diary", active: null });
    await loading;
    expect(useDiaryStore.getState().active?.id).toBe("s1");
    const sending = useDiaryStore.getState().send("save", { file_path: "/m.py" });
    (await next("POST /api/diary/entries")).answer({ recorded: true });
    expect(await sending).toBe(true);
  });

  it("a session stopped isn't shown as recording again by an older answer", async () => {
    useDiaryStore.setState({ loaded: true, available: true, active: session(false).active });
    const loading = useDiaryStore.getState().load();
    const read = await next("GET /api/diary");
    const stopping = useDiaryStore.getState().stop();
    (await next("POST /api/diary/stop")).answer({ available: true, folder: "/diary", active: null, stopped: "s1" });
    expect(await stopping).toBe("s1");
    read.answer(session(false));
    await loading;
    expect(useDiaryStore.getState().active).toBeNull();
  });
});

describe("the lock of the model that is open (#795)", () => {
  const FILE = "GET /api/model/edit-mode";

  it("opened again before its first answer came: the older answer isn't shown", async () => {
    const store = useEditLockStore.getState();
    const one = store.refresh("/a.py");
    const old = await next(FILE);
    const two = store.refresh("/b.py");
    (await next(FILE)).answer({ mode: "editable" });
    await two;
    const three = store.refresh("/a.py");
    (await next(FILE)).answer({ mode: "viewOnly", rule: "lock" });
    await three;
    old.answer({ mode: "editable" });
    await one;
    expect(useEditLockStore.getState().mode).toBe("viewOnly");
  });

  it("a change still out for one model doesn't hold up another's answer", async () => {
    useEditLockStore.setState({ filePath: "/a.py", mode: "editable", rule: null });
    const locking = useEditLockStore.getState().setMode("viewOnly");
    const save = await next("POST /api/model/edit-mode");
    const opening = useEditLockStore.getState().refresh("/b.py");
    (await next(FILE)).answer({ mode: "editable" });
    await opening;
    expect(useEditLockStore.getState().mode).toBe("editable");
    save.answer({ mode: "viewOnly", rule: "lock" });
    await locking;
    expect(useEditLockStore.getState()).toMatchObject({ filePath: "/b.py", mode: "editable" });
  });
});
