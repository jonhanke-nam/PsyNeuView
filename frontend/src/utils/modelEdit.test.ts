/**
 * The one way an edit changes the model's code (#784): what is written, what
 * is refused, what History holds and what typing meanwhile does. The edits
 * themselves, pressed in the page, are in e2e/graph-edits-keep-code.spec.ts.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useHistoryStore } from "@/stores/historyStore";
import { useModelStore } from "@/stores/modelStore";
import { editModel } from "./modelEdit";
import { changed, lines, randomFrom } from "./randomCode";

const SAVED = "a = 1\nb = 2\n";
const TYPED = "a = 1\nb = 2\ntyped = 3\n";
const model = { compositions: [{ kind: "composition", varName: "comp", name: "comp", nodes: [], projections: [] }], lineMap: {} };

/** A server that keeps the file: what each request writes, and what it was asked. */
let file = "";
let asked: string[] = [];
let builds = true;
let saves = true;
let shown = "";
let hold: Promise<void> | null = null;
function server(edit: (text: string) => string) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { body?: string }) => {
    const body = JSON.parse(init?.body ?? "{}");
    const route = url.replace("/api/model/", "");
    if (!route.startsWith("sidecars")) asked.push(route);
    shown = useModelStore.getState().source;
    const answer = (status: number, data: unknown) => ({
      ok: status === 200, status, statusText: "", json: async () => data, text: async () => JSON.stringify(data),
    });
    if (route === "preview") {
      return answer(200, { preview_path: "/p.py", model: builds ? model : { error: "invalid syntax (line 3)", compositions: [] } });
    }
    if (route === "save-source") {
      if (!saves) return answer(409, { detail: { reason: "changed_on_disk" } });
      file = body.source;
      return answer(200, { model, layout: {}, source: file });
    }
    if (route === "structural-change") {
      await hold;
      if (body.changes.action === "refused") return answer(400, { detail: "no such node" });
      file = edit(file);
      return answer(200, { model, layout: {}, source: file });
    }
    return answer(200, {});
  }));
}
const state = () => useModelStore.getState();
const steps = () => useHistoryStore.getState().past.map((s) => s.description);
const change = (action: string, step = "Added c") => editModel("/api/model/structural-change", { changes: { action } }, { step });

beforeEach(async () => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
    clear: () => kept.clear(),
  });
  file = SAVED;
  asked = [];
  builds = saves = true;
  hold = null;
  server((text) => `${text}c = 4\n`);
  state().setFilePath("/m.py");
  state().setSource(SAVED);
  state().loadModelFromServer(model, {});
  await new Promise((r) => setTimeout(r, 5));
  useHistoryStore.setState({ isRestoring: false });
});

describe("an edit with code that isn't saved (#784)", () => {
  it("is made to that code: both are in the editor and the file, and the typing is a step of its own", async () => {
    state().setSource(TYPED);
    expect((await change("add_node")).ok).toBe(true);
    expect(asked).toEqual(["preview", "save-source", "structural-change"]);
    expect(file).toBe(`${TYPED}c = 4\n`);
    expect(state().source).toBe(file);
    expect(state().savedSource).toBe(file);
    await new Promise((r) => setTimeout(r, 5));
    expect(steps().slice(-2)).toEqual(["Edited the code", "Added c"]);
    expect(useHistoryStore.getState().undo()?.source).toBe(TYPED);
  });

  it("doesn't build code again that the live preview has built, nor save what is saved", async () => {
    state().setSource(TYPED);
    useModelStore.setState({ lastGoodSource: TYPED });
    await change("add_node");
    expect(asked).toEqual(["save-source", "structural-change"]);
    asked = [];
    await change("add_node");
    expect(asked).toEqual(["structural-change"]);
  });

  it("is refused when that code can't be built: nothing is written, and the code stays", async () => {
    builds = false;
    state().setSource(TYPED);
    const edit = await change("add_node");
    expect(edit).toMatchObject({ ok: false, reason: expect.stringMatching(/can't be built as it stands: invalid syntax \(line 3\)\. Fix it/) });
    expect(asked).toEqual(["preview"]);
    expect(file).toBe(SAVED);
    expect(state().source).toBe(TYPED);
  });

  it("is refused when that code can't be saved: the edit isn't made, and the code stays", async () => {
    saves = false;
    state().setSource(TYPED);
    const edit = await change("add_node");
    expect(edit).toMatchObject({ ok: false, reason: expect.stringContaining("couldn't be saved") });
    expect(asked).not.toContain("structural-change");
    expect(state().source).toBe(TYPED);
  });

  it("refused by the server, leaves the code and adds no step for it", async () => {
    state().setSource(TYPED);
    expect(await change("refused", "Deleted x")).toEqual({ ok: false, reason: "no such node" });
    expect(state().source).toBe(TYPED);
    expect(steps()).not.toContain("Deleted x");
  });
});

describe("edits in turn (#784)", () => {
  it("code typed while an edit is out is kept on top of it, not saved", async () => {
    let release = () => {};
    hold = new Promise<void>((r) => (release = r));
    const edit = change("add_node");
    await vi.waitFor(() => expect(asked).toContain("structural-change"));
    state().setSource(`top = 0\n${SAVED}`);
    release();
    expect((await edit).ok).toBe(true);
    expect(state().source).toBe(`top = 0\n${SAVED}c = 4\n`);
    expect(state().savedSource).toBe(`${SAVED}c = 4\n`);
  });

  it("two made together are made one after the other, the second to the first's code", async () => {
    server((text) => `${text}line${text.split("\n").length}\n`);
    await Promise.all([change("add_node", "one"), change("add_node", "two")]);
    expect(file).toBe(`${SAVED}line3\nline4\n`);
    expect(steps().slice(-2)).toEqual(["one", "two"]);
  });

  it("shows how the code will look meanwhile, and puts it back when the edit is refused", async () => {
    await editModel("/api/model/structural-change", { changes: { action: "refused" } }, { step: "x", meanwhile: () => "soon" });
    expect(shown).toBe("soon");
    expect(state().source).toBe(SAVED);
  });

  it("a newer edit of the same thing replaces one still waiting; others all run", async () => {
    const set = (replaces: string) => editModel("/api/model/structural-change", { changes: {} }, { step: replaces, replaces });
    const all = await Promise.all([set("gain"), set("gain"), set("slope")]);
    expect(all.map((e) => e.ok)).toEqual([false, true, true]);
    expect(all[0]).toMatchObject({ replaced: true });
  });
});

/** Hold the edit's reply, do `meanwhile`, let it go. */
async function editWhile(meanwhile: () => void, options: { meanwhile?: (source: string) => string | null } = {}) {
  let release = () => {};
  hold = new Promise<void>((r) => (release = r));
  asked = [];
  const edit = editModel("/api/model/structural-change", { changes: { action: "set" } }, { step: "Set a", ...options });
  await vi.waitFor(() => expect(asked).toContain("structural-change"), { interval: 1 });
  meanwhile();
  release();
  const result = await edit;
  await new Promise((r) => setTimeout(r, 0));
  return result;
}

describe("typed over the same lines as an edit that is out (#784)", () => {
  it("refuses the edit and says so: the typed line stays alone, and the file is as it was", async () => {
    server((text) => text.replace("a = 1", "a = 4"));
    const result = await editWhile(() => state().setSource("a = 3\nb = 2\n"));
    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("You typed over the same lines") });
    expect(state().source).toBe("a = 3\nb = 2\n");
    expect(file).toBe(SAVED);
    expect(state().savedSource).toBe(SAVED);
    expect(steps()).not.toContain("Set a");
  });

  it("but not when the edit was already shown there: what is typed over it is newer, and goes on top", async () => {
    server((text) => text.replace("a = 1", "a = 4").replace("b = 2", "b = 5"));
    const soon = "a = 4\nb = 5\n";
    await editWhile(() => state().setSource("a = 3\nb = 5\n"), { meanwhile: () => soon });
    expect(file).toContain("a = 4");
    expect(state().source).toBe("a = 3\nb = 5\n");
  });

  it("says so when the file can't be put back", async () => {
    server((text) => text.replace("a = 1", "a = 4"));
    const result = await editWhile(() => {
      state().setSource("a = 3\nb = 2\n");
      saves = false;
    });
    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("the file has the edit and couldn't be put back") });
    expect(state().source).toBe("a = 3\nb = 2\n");
  });

  it("keeps a deleted node's lines out when lines above and below them were typed", async () => {
    server((text) => text.replace("b = 2\n", ""));
    expect((await editWhile(() => state().setSource("top = 0\na = 1\nb = 2\nend = 9\n"))).ok).toBe(true);
    expect(state().source).toBe("top = 0\na = 1\nend = 9\n");
  });

  it("refuses it in code too long to compare, and makes it there when nothing was typed", async () => {
    const long = Array.from({ length: 5200 }, (_, i) => `v${i} = ${i}`).join("\n");
    file = long;
    state().setSource(long);
    useModelStore.setState({ savedSource: long });
    server((text) => `${text}\nc = 4`);
    const result = await editWhile(() => state().setSource(`top = 0\n${long}`));
    expect(result.ok).toBe(false);
    expect(state().source).toBe(`top = 0\n${long}`);
    expect(file).toBe(long);
    state().setSource(long);
    expect((await editWhile(() => undefined)).ok).toBe(true);
    expect(state().source).toBe(`${long}\nc = 4`);
  });

  it("whatever is typed and edited, the editor has both, or the typed code with the file as it was", async () => {
    const random = randomFrom(7);
    let refused = 0;
    for (let n = 0; n < 150; n++) {
      const base = lines(random, 8);
      const typed = changed(random, base, "typed").join("\n");
      const edited = changed(random, base, "edit").join("\n");
      const was = base.join("\n");
      file = was;
      state().setSource(was);
      useModelStore.setState({ savedSource: was, lastGoodSource: was });
      server(() => edited);
      const result = await editWhile(() => state().setSource(typed));
      if (result.ok) {
        expect(file).toBe(edited);
        for (const line of [...typed.split("\n"), ...edited.split("\n")].filter((l) => /typed|edit/.test(l))) {
          expect(state().source.split("\n").filter((l) => l === line)).toHaveLength(1);
        }
      } else {
        refused++;
        expect(state().source).toBe(typed);
        expect(file).toBe(was);
      }
    }
    expect(refused).toBeGreaterThan(10);
    expect(refused).toBeLessThan(140);
  });
});

describe("another model opened while an edit's typed code is being built (#784)", () => {
  it("leaves the second model's unsaved code alone: nothing is written to its file", async () => {
    let release = () => {};
    const saved: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? "{}");
      if (url.endsWith("/save-source")) saved.push(body.file_path);
      if (url.endsWith("/structural-change")) saved.push(`edit ${body.file_path}`);
      if (url.endsWith("/preview") && body.file_path === "/m.py") await new Promise<void>((r) => (release = r));
      const data = { preview_path: "/p.py", model, layout: {}, source: body.source };
      return { ok: true, status: 200, statusText: "", json: async () => data, text: async () => JSON.stringify(data) };
    }));
    state().setSource(TYPED);
    const edit = change("add_node");
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/model/preview", expect.anything()));
    state().setFilePath("/other.py");
    state().setSource("z = 1\n");
    useModelStore.setState({ savedSource: "z = 1\n" });
    state().setSource("z = 1\nnot saved = 2\n");
    release();
    expect(await edit).toMatchObject({ ok: false, reason: "Another model was opened first." });
    expect(saved).toEqual([]);
    expect(state().source).toBe("z = 1\nnot saved = 2\n");
    expect(state().savedSource).toBe("z = 1\n");
  });
});

describe("an edit that writes what the model holds (#784)", () => {
  it("is asked for at its turn, with the typed code built; one that can't be written is refused", async () => {
    state().setSource(TYPED);
    let seen = "";
    const edit = await editModel("/api/model/structural-change", () => {
      seen = state().savedSource ?? "";
      return { changes: { action: "x" } };
    }, { step: "x" });
    expect(edit.ok).toBe(true);
    expect(seen).toBe(TYPED);
    const before = file;
    const refused = await editModel("/api/model/structural-change", () => {
      throw new Error("not this one");
    }, { step: "y" });
    expect(refused).toEqual({ ok: false, reason: "not this one" });
    expect(file).toBe(before);
  });
});
