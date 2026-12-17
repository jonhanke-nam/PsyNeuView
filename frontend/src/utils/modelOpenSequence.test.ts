/** The newest model open wins (#386). */

import { readFileSync, readdirSync, statSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useModelStore } from "@/stores/modelStore";
import { useFailedOpenStore } from "@/stores/failedOpenStore";
import { beginModelOpen, isNewestModelOpen, mayShowOpened, reportFailedOpen, withStillShowing } from "./modelOpenSequence";
import { mayDiscard } from "@/utils/discardQuestion";

/** An answer that arrives when the test says so. */
function later<T>() {
  let resolve: (v: T) => void = () => {};
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

/** The shape of every open: take a ticket, wait for the answer, apply it if newest. */
async function openModel(name: string, answer: Promise<string>, shown: string[]) {
  const ticket = beginModelOpen();
  const model = await answer;
  if (!isNewestModelOpen(ticket)) return;
  shown.push(`${name}:${model}`);
}

describe("model open tickets", () => {
  it("only the newest ticket is current", () => {
    const first = beginModelOpen();
    expect(isNewestModelOpen(first)).toBe(true);
    const second = beginModelOpen();
    expect(isNewestModelOpen(first)).toBe(false);
    expect(isNewestModelOpen(second)).toBe(true);
  });

  it("a slow older answer arriving last is dropped", async () => {
    const shown: string[] = [];
    const slow = later<string>();
    const fast = later<string>();
    const a = openModel("Cohen_Huston1994", slow.promise, shown);
    const b = openModel("Gilzenrat", fast.promise, shown);
    fast.resolve("built");
    slow.resolve("built");
    await Promise.all([a, b]);
    expect(shown).toEqual(["Gilzenrat:built"]);
  });

  it("an older answer arriving first is dropped too, not shown in passing", async () => {
    const shown: string[] = [];
    const first = later<string>();
    const second = later<string>();
    const a = openModel("Nieuwenhuis", first.promise, shown);
    const b = openModel("Stroop", second.promise, shown);
    first.resolve("built");
    await a;
    second.resolve("built");
    await b;
    expect(shown).toEqual(["Stroop:built"]);
  });

  it("three quick opens show only the last", async () => {
    const shown: string[] = [];
    const answers = [later<string>(), later<string>(), later<string>()];
    const opens = ["A", "B", "C"].map((n, i) => openModel(n, answers[i].promise, shown));
    answers[2].resolve("built");
    answers[0].resolve("built");
    answers[1].resolve("built");
    await Promise.all(opens);
    expect(shown).toEqual(["C:built"]);
  });
});

describe("a failed open says which model is still open", () => {
  beforeEach(() => useModelStore.setState({ filePath: "", bundleOrigin: null }));

  it("names the open model", () => {
    useModelStore.setState({ filePath: "/models/Cohen_Huston1994.py" });
    expect(withStillShowing("Failed to load: File not found: /x/missing.py")).toBe(
      "Failed to load: File not found: /x/missing.py. Nothing new was opened: Cohen_Huston1994.py is still the open model.",
    );
  });

  it("names a bundle by the bundle, not its working copy", () => {
    useModelStore.setState({ filePath: "/tmp/work/m.py", bundleOrigin: "/models/m.pnlproject" });
    expect(withStillShowing("Failed to open bundle: bad zip.")).toMatch(/: m\.pnlproject is still the open model\.$/);
  });

  it("says nothing more when no model is open", () => {
    expect(withStillShowing("Failed to load: nope.")).toBe("Failed to load: nope");
  });
});

describe("a failed open is kept for the banner over the graph (#401)", () => {
  beforeEach(() => {
    useModelStore.setState({ filePath: "", bundleOrigin: null });
    useFailedOpenStore.getState().clear();
  });

  it("keeps what was tried, why, which model is still open, and how to try again", () => {
    useModelStore.setState({ filePath: "/models/stroop_reference_basic.py" });
    let tries = 0;
    reportFailedOpen("missing.py", "File not found: /x/missing.py.", () => { tries += 1; });
    const failed = useFailedOpenStore.getState().failed;
    expect(failed).toMatchObject({
      attempted: "missing.py",
      reason: "File not found: /x/missing.py",
      shownPath: "/models/stroop_reference_basic.py",
    });
    failed?.retry();
    expect(tries).toBe(1);
  });

  it("an error object is shown by its message, and an empty reason still says something", () => {
    reportFailedOpen("a.py", new TypeError("Failed to fetch"), () => {});
    expect(useFailedOpenStore.getState().failed?.reason).toBe("TypeError: Failed to fetch");
    reportFailedOpen("a.py", "", () => {});
    expect(useFailedOpenStore.getState().failed?.reason).toBe("unknown error");
  });

  it("starting another open clears it", () => {
    reportFailedOpen("missing.py", "nope", () => {});
    beginModelOpen();
    expect(useFailedOpenStore.getState().failed).toBeNull();
  });
});

describe("code that isn't saved when a model opens (#822)", () => {
  const set = (filePath: string | null, source: string, savedSource = source) =>
    useModelStore.setState({ filePath, source, savedSource, bundleOrigin: null });
  let confirm: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    confirm = vi.fn().mockReturnValue(false);
    vi.stubGlobal("window", { confirm });
    set("/m/a.py", "a");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    set(null, "");
  });

  it("asks before the open only when something isn't saved", () => {
    expect(mayDiscard()).toBe(true);
    set(null, "typed", "");
    expect(mayDiscard()).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    set("/m/a.py", "typed", "a");
    expect(mayDiscard("Import")).toBe(false);
    expect(confirm).toHaveBeenCalledWith("You have unsaved changes that will be lost. Import anyway?");
  });

  it("asks again only about what was typed after that", async () => {
    set("/m/a.py", "typed", "a");
    const ticket = beginModelOpen();
    expect(await mayShowOpened(ticket, "/m/b.py")).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    set("/m/a.py", "typed more", "a");
    expect(await mayShowOpened(ticket, "/m/b.py")).toBe(false);
    expect(confirm.mock.calls[0][0]).toMatch(/^You changed a\.py while b\.py was opening/);
    confirm.mockReturnValue(true);
    expect(await mayShowOpened(ticket, "/m/b.py")).toBe(true);
  });

  it("doesn't ask when a tutorial replaces its own copy, or a newer open was asked for", async () => {
    const ticket = beginModelOpen();
    set("/m/a.py", "typed", "a");
    expect(await mayShowOpened(ticket, "/m/b.py", { ask: false })).toBe(true);
    beginModelOpen();
    expect(await mayShowOpened(ticket, "/m/b.py")).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("the open file, saved since it was asked for: what arrived is older and isn't shown", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    const ticket = beginModelOpen();
    expect(await mayShowOpened(ticket, "/m/a.py")).toBe(true);
    set("/m/a.py", "newer");
    expect(await mayShowOpened(ticket, "/m/a.py")).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    expect(useModelStore.getState().source).toBe("newer");
  });

  it("every place that opens a model asks", () => {
    const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((n) => {
        const f = path.join(dir, n);
        return statSync(f).isDirectory() ? files(f) : /\.tsx?$/.test(n) && !/\.test\./.test(n) ? [f] : [];
      });
    const opens = files(src).flatMap((f) => {
      const text = readFileSync(f, "utf8");
      return [...text.matchAll(/(?<![\w])setFilePath\(([^)]*)\)/g)]
        // Save As, which writes the code first; and the tutorial guard's own, which is asked before.
        .filter((m) => !m[1].includes("keepPanels") && !text.slice(0, m.index).endsWith("switchFileUnasked: (path: string) => useModelStore.getState()."))
        .map((m) => ({ at: `${path.relative(src, f)}:${text.slice(0, m.index).split("\n").length}`, asks: text.slice(Math.max(0, m.index - 900), m.index).includes("mayShowOpened(") }));
    });
    expect(opens.length).toBeGreaterThan(10);
    expect(opens.filter((o) => !o.asks).map((o) => o.at)).toEqual([]);
  });
});
