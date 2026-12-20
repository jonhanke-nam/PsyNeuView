import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * #930: "Open the setting" scrolled the show_graph setting to the middle once,
 * then the Developer section's install details loaded above it and pushed it
 * off screen. `keepInView` re-centres it while the section changes size, and
 * stops once it has settled, after a cap, or when the user scrolls or clicks.
 *
 * Node, not jsdom (vitest.config.ts): the window, ResizeObserver and elements
 * are stubbed.
 */
type Listener = () => void;
const listeners = new Map<string, Set<Listener>>();
let observers: { cb: () => void; disconnected: boolean; observed: unknown[] }[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  listeners.clear();
  observers = [];
  vi.stubGlobal("window", {
    setTimeout: (f: () => void, ms: number) => setTimeout(f, ms),
    clearTimeout: (t: ReturnType<typeof setTimeout>) => clearTimeout(t),
    addEventListener: (type: string, f: Listener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(f);
    },
    removeEventListener: (type: string, f: Listener) => listeners.get(type)?.delete(f),
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      o: { cb: () => void; disconnected: boolean; observed: unknown[] };
      constructor(cb: () => void) {
        this.o = { cb, disconnected: false, observed: [] };
        observers.push(this.o);
      }
      observe(el: unknown) {
        this.o.observed.push(el);
      }
      disconnect() {
        this.o.disconnected = true;
      }
    },
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const fire = (type: string) => listeners.get(type)?.forEach((f) => f());
const resize = () => observers.forEach((o) => !o.disconnected && o.cb());

async function setup() {
  const { keepInView, SETTLED_MS, KEEP_IN_VIEW_MS } = await import("./SettingsSearch");
  const row = { scrollIntoView: vi.fn() } as unknown as HTMLElement;
  const child = {};
  const root = { children: [child] } as unknown as HTMLElement;
  return { keepInView, SETTLED_MS, KEEP_IN_VIEW_MS, row, root, child };
}

describe("keepInView (#930)", () => {
  it("watches the section and everything in it", async () => {
    const { keepInView, row, root, child } = await setup();
    keepInView(row, root);
    expect(observers[0].observed).toEqual([root, child]);
  });

  it("re-centres the setting each time the section changes size while it loads", async () => {
    const { keepInView, SETTLED_MS, row, root } = await setup();
    keepInView(row, root);
    // Install details arrive, in two parts, each before the section settles.
    vi.advanceTimersByTime(SETTLED_MS - 100);
    resize();
    vi.advanceTimersByTime(SETTLED_MS - 100);
    resize();
    expect(row.scrollIntoView).toHaveBeenCalledTimes(2);
    expect(row.scrollIntoView).toHaveBeenLastCalledWith({ block: "center" });
    // Settled: a later change of size no longer moves the page.
    vi.advanceTimersByTime(SETTLED_MS + 1);
    expect(observers[0].disconnected).toBe(true);
    resize();
    expect(row.scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it("gives up after the cap, however long the section keeps changing", async () => {
    const { keepInView, SETTLED_MS, KEEP_IN_VIEW_MS, row, root } = await setup();
    keepInView(row, root);
    for (let t = 0; t < KEEP_IN_VIEW_MS; t += SETTLED_MS / 2) {
      resize();
      vi.advanceTimersByTime(SETTLED_MS / 2);
    }
    expect(observers[0].disconnected).toBe(true);
  });

  it.each(["wheel", "pointerdown", "keydown", "touchstart"])("stops at once on the user's %s", async (type) => {
    const { keepInView, row, root } = await setup();
    keepInView(row, root);
    fire(type);
    expect(observers[0].disconnected).toBe(true);
    resize();
    expect(row.scrollIntoView).not.toHaveBeenCalled();
    expect(listeners.get(type)?.size ?? 0).toBe(0);
  });
});
