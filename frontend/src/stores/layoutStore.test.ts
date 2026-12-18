import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Which panels show (#189), and the one key per panel (#191).
 *
 * The store reads storage when it is first imported, so each test stands in a
 * page's storage first and imports the module fresh.
 */
async function freshStore() {
  vi.resetModules();
  return import("./layoutStore");
}

describe("the default layout (#189)", () => {
  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, v),
      removeItem: (k: string) => void items.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is the graph alone: no code editor, no bottom panel", async () => {
    const { useLayoutStore } = await freshStore();
    const s = useLayoutStore.getState();
    expect(s.graphVisible).toBe(true);
    expect(s.codeVisible).toBe(false);
    expect(s.bottomVisible).toBe(false);
  });

  it("keeps a choice someone already made", async () => {
    // Someone who turned the code editor on before this default changed
    // still has it; only people with nothing stored get the new default.
    localStorage.setItem("psyneuview_layout_code_visible", "true");
    localStorage.setItem("psyneuview_layout_bottom_visible", "true");
    const { useLayoutStore } = await freshStore();
    expect(useLayoutStore.getState().codeVisible).toBe(true);
    expect(useLayoutStore.getState().bottomVisible).toBe(true);
  });

  it("stores a toggle like a Layout-menu change", async () => {
    const { useLayoutStore } = await freshStore();
    expect(useLayoutStore.getState().togglePanel("code")).toBe(true);
    expect(useLayoutStore.getState().codeVisible).toBe(true);
    expect(localStorage.getItem("psyneuview_layout_code_visible")).toBe("true");
  });

  it("refuses to hide the last visible panel, and says so", async () => {
    const { useLayoutStore } = await freshStore();
    // Graph alone: hiding it would leave nothing.
    expect(useLayoutStore.getState().togglePanel("graph")).toBe(false);
    expect(useLayoutStore.getState().graphVisible).toBe(true);
    // With the code editor on too, the graph can go.
    useLayoutStore.getState().togglePanel("code");
    expect(useLayoutStore.getState().togglePanel("graph")).toBe(true);
    expect(useLayoutStore.getState().graphVisible).toBe(false);
    // ...and now the code editor is the last one.
    expect(useLayoutStore.getState().togglePanel("code")).toBe(false);
    expect(useLayoutStore.getState().codeVisible).toBe(true);
  });

  it("every way of hiding a panel reports a refusal the same way (#213)", async () => {
    const { useLayoutStore } = await freshStore();
    // Graph alone: the Layout menu's setPanelVisible and the bottom panel's
    // collapse (toggleBottom) both have to be able to tell the person why.
    expect(useLayoutStore.getState().setPanelVisible("graph", false)).toBe(false);
    expect(useLayoutStore.getState().graphVisible).toBe(true);
    // Showing a panel is never refused.
    expect(useLayoutStore.getState().setPanelVisible("bottom", true)).toBe(true);
    expect(useLayoutStore.getState().setPanelVisible("graph", false)).toBe(true);
    expect(useLayoutStore.getState().toggleBottom()).toBe(false);
    expect(useLayoutStore.getState().bottomVisible).toBe(true);
    expect(useLayoutStore.getState().toggleGraph()).toBe(true);
    expect(useLayoutStore.getState().toggleBottom()).toBe(true);
    expect(useLayoutStore.getState().bottomVisible).toBe(false);
  });

  it("the Components panel toggles through its own store", async () => {
    const { useLayoutStore } = await freshStore();
    const { usePaletteStore } = await import("./paletteStore");
    const was = usePaletteStore.getState().isOpen;
    expect(useLayoutStore.getState().togglePanel("palette")).toBe(true);
    expect(usePaletteStore.getState().isOpen).toBe(!was);
  });
});

describe("a walkthrough's layout (#189)", () => {
  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, v),
      removeItem: (k: string) => void items.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  // Each fresh import stands in for another window on the same storage (#172).
  it("still puts the layout back after a second window took the stored copy", async () => {
    const first = await freshStore();
    const { usePaletteStore } = await import("./paletteStore");
    usePaletteStore.getState().setOpen(false);
    first.useLayoutStore.getState().showEverythingForWalkthrough();

    // A window opened during it, with no walkthrough of its own, loads like this.
    const second = await freshStore();
    second.useLayoutStore.getState().restoreLayoutAfterWalkthrough();
    expect(second.useLayoutStore.getState().codeVisible).toBe(false);
    expect(localStorage.getItem(first.LS_BEFORE_WALKTHROUGH)).toBeNull();

    first.useLayoutStore.getState().restoreLayoutAfterWalkthrough();
    const after = first.useLayoutStore.getState();
    expect([after.codeVisible, after.graphVisible, after.bottomVisible]).toEqual([false, true, false]);
    expect(localStorage.getItem("psyneuview_layout_code_visible")).toBe("false");
  });

  it("puts the layout back in both windows when each runs a walkthrough", async () => {
    const first = await freshStore();
    first.useLayoutStore.getState().showEverythingForWalkthrough();
    const second = await freshStore();
    second.useLayoutStore.getState().showEverythingForWalkthrough();

    first.useLayoutStore.getState().restoreLayoutAfterWalkthrough();
    second.useLayoutStore.getState().restoreLayoutAfterWalkthrough();
    for (const { useLayoutStore } of [first, second]) {
      const s = useLayoutStore.getState();
      expect([s.codeVisible, s.graphVisible, s.bottomVisible]).toEqual([false, true, false]);
    }
    expect(localStorage.getItem(first.LS_BEFORE_WALKTHROUGH)).toBeNull();
  });

  it("shows everything while it runs and puts the learner's layout back", async () => {
    const { useLayoutStore, LS_BEFORE_WALKTHROUGH } = await freshStore();
    const { usePaletteStore } = await import("./paletteStore");
    usePaletteStore.getState().setOpen(false);

    useLayoutStore.getState().showEverythingForWalkthrough();
    const during = useLayoutStore.getState();
    expect([during.codeVisible, during.graphVisible, during.bottomVisible]).toEqual([true, true, true]);
    expect(usePaletteStore.getState().isOpen).toBe(true);
    expect(localStorage.getItem(LS_BEFORE_WALKTHROUGH)).not.toBeNull();

    useLayoutStore.getState().restoreLayoutAfterWalkthrough();
    const after = useLayoutStore.getState();
    expect([after.codeVisible, after.graphVisible, after.bottomVisible]).toEqual([false, true, false]);
    expect(usePaletteStore.getState().isOpen).toBe(false);
    // Forgotten once restored, so a later restore is a no-op.
    expect(localStorage.getItem(LS_BEFORE_WALKTHROUGH)).toBeNull();
  });

  it("keeps the layout from before when a walkthrough restarts after a reload", async () => {
    const { useLayoutStore } = await freshStore();
    useLayoutStore.getState().showEverythingForWalkthrough();
    // A reload: the store comes back reading the tutorial layout from storage…
    const again = await freshStore();
    expect(again.useLayoutStore.getState().codeVisible).toBe(true);
    // ...the walkthrough starts over and must not remember *that* as the learner's.
    again.useLayoutStore.getState().showEverythingForWalkthrough();
    again.useLayoutStore.getState().restoreLayoutAfterWalkthrough();
    expect(again.useLayoutStore.getState().codeVisible).toBe(false);
    expect(again.useLayoutStore.getState().bottomVisible).toBe(false);
  });

  it("restoring with nothing remembered changes nothing", async () => {
    const { useLayoutStore } = await freshStore();
    useLayoutStore.getState().togglePanel("code");
    useLayoutStore.getState().restoreLayoutAfterWalkthrough();
    expect(useLayoutStore.getState().codeVisible).toBe(true);
  });
});

describe("a blank screen by choice (#215)", () => {
  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, v),
      removeItem: (k: string) => void items.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is off by default, and off for any stored value but \"true\"", async () => {
    expect((await freshStore()).useLayoutStore.getState().allowBlank).toBe(false);
    localStorage.setItem("psyneuview.layout.allowBlank", "yes please");
    expect((await freshStore()).useLayoutStore.getState().allowBlank).toBe(false);
    localStorage.setItem("psyneuview.layout.allowBlank", "true");
    expect((await freshStore()).useLayoutStore.getState().allowBlank).toBe(true);
  });

  it("lets the last panel go once the setting is on, and the screen is blank", async () => {
    const { useLayoutStore } = await freshStore();
    useLayoutStore.getState().setAllowBlank(true);
    expect(localStorage.getItem("psyneuview.layout.allowBlank")).toBe("true");
    expect(useLayoutStore.getState().isBlank()).toBe(false);
    expect(useLayoutStore.getState().togglePanel("graph")).toBe(true);
    expect(useLayoutStore.getState().graphVisible).toBe(false);
    expect(useLayoutStore.getState().isBlank()).toBe(true);
    // Every way of hiding agrees.
    useLayoutStore.getState().setPanelVisible("bottom", true);
    expect(useLayoutStore.getState().setPanelVisible("bottom", false)).toBe(true);
    useLayoutStore.getState().toggleCode();
    expect(useLayoutStore.getState().toggleCode()).toBe(true);
    expect(useLayoutStore.getState().isBlank()).toBe(true);
  });

  it("opens the graph by default when a model loads on a blank screen, and only then", async () => {
    const { useLayoutStore } = await freshStore();
    // Not blank: a load changes nothing.
    expect(useLayoutStore.getState().showPanelsForOpen()).toBe(false);
    expect(useLayoutStore.getState().codeVisible).toBe(false);
    useLayoutStore.getState().setAllowBlank(true);
    useLayoutStore.getState().togglePanel("graph");
    expect(useLayoutStore.getState().isBlank()).toBe(true);
    expect(useLayoutStore.getState().showPanelsForOpen()).toBe(true);
    const s = useLayoutStore.getState();
    expect([s.codeVisible, s.graphVisible, s.bottomVisible]).toEqual([false, true, false]);
    expect(localStorage.getItem("psyneuview_layout_graph_visible")).toBe("true");
  });

  it("opens the chosen panels instead, leaving the Components panel alone unless chosen", async () => {
    const { useLayoutStore } = await freshStore();
    const { usePaletteStore } = await import("./paletteStore");
    usePaletteStore.getState().setOpen(false);
    useLayoutStore.getState().setAllowBlank(true);
    useLayoutStore.getState().togglePanel("graph");

    expect(useLayoutStore.getState().setBlankLoadPanels(["bottom", "code"])).toBe(true);
    // Stored in Settings' order, as a list.
    expect(JSON.parse(localStorage.getItem("psyneuview.layout.blankLoadPanels")!)).toEqual(["code", "bottom"]);
    useLayoutStore.getState().showPanelsForOpen();
    let s = useLayoutStore.getState();
    expect([s.codeVisible, s.graphVisible, s.bottomVisible]).toEqual([true, false, true]);
    expect(usePaletteStore.getState().isOpen).toBe(false);

    // Blank again, with the Components panel chosen too.
    useLayoutStore.getState().togglePanel("code");
    useLayoutStore.getState().togglePanel("bottom");
    expect(useLayoutStore.getState().isBlank()).toBe(true);
    useLayoutStore.getState().setBlankLoadPanels(["graph", "palette"]);
    useLayoutStore.getState().showPanelsForOpen();
    s = useLayoutStore.getState();
    expect([s.codeVisible, s.graphVisible, s.bottomVisible]).toEqual([false, true, false]);
    expect(usePaletteStore.getState().isOpen).toBe(true);
  });

  it("keeps one of the graph, the code editor and the Inspector panel in the chosen set", async () => {
    const { useLayoutStore } = await freshStore();
    expect(useLayoutStore.getState().setBlankLoadPanels(["palette"])).toBe(false);
    expect(useLayoutStore.getState().setBlankLoadPanels([])).toBe(false);
    expect(useLayoutStore.getState().blankLoadPanels).toEqual(["graph"]);
    expect(localStorage.getItem("psyneuview.layout.blankLoadPanels")).toBeNull();
  });

  it("falls back to the graph for a stored set that is corrupt, unknown or unusable", async () => {
    for (const raw of ["not json", "{}", "\"graph\"", "[]", "[\"palette\"]", "[\"sidebar\", 3]"]) {
      localStorage.setItem("psyneuview.layout.blankLoadPanels", raw);
      expect((await freshStore()).useLayoutStore.getState().blankLoadPanels, raw).toEqual(["graph"]);
    }
    // Unknown entries are dropped from a usable set; duplicates fold.
    localStorage.setItem("psyneuview.layout.blankLoadPanels", JSON.stringify(["bottom", "sidebar", "bottom", "graph"]));
    expect((await freshStore()).useLayoutStore.getState().blankLoadPanels).toEqual(["graph", "bottom"]);
  });

  it("brings the graph back when the setting is turned off while the screen is blank", async () => {
    const { useLayoutStore } = await freshStore();
    useLayoutStore.getState().setAllowBlank(true);
    useLayoutStore.getState().togglePanel("graph");
    expect(useLayoutStore.getState().isBlank()).toBe(true);
    useLayoutStore.getState().setAllowBlank(false);
    expect(useLayoutStore.getState().allowBlank).toBe(false);
    expect(useLayoutStore.getState().graphVisible).toBe(true);
    expect(localStorage.getItem("psyneuview_layout_graph_visible")).toBe("true");
    // ...and the refusal is back.
    expect(useLayoutStore.getState().togglePanel("graph")).toBe(false);
  });

  it("turning it off with panels showing changes none of them", async () => {
    const { useLayoutStore } = await freshStore();
    useLayoutStore.getState().setAllowBlank(true);
    useLayoutStore.getState().togglePanel("code");
    useLayoutStore.getState().togglePanel("graph");
    useLayoutStore.getState().setAllowBlank(false);
    const s = useLayoutStore.getState();
    expect([s.codeVisible, s.graphVisible, s.bottomVisible]).toEqual([true, false, false]);
  });

  it("a reload while blank stays blank with the setting on, and shows the graph with it off", async () => {
    const first = await freshStore();
    first.useLayoutStore.getState().setAllowBlank(true);
    first.useLayoutStore.getState().togglePanel("graph");
    expect(first.useLayoutStore.getState().isBlank()).toBe(true);

    const again = await freshStore();
    expect(again.useLayoutStore.getState().isBlank()).toBe(true);

    // The setting turned off (from another window, say), the stored blank is read as the graph.
    localStorage.setItem("psyneuview.layout.allowBlank", "false");
    const later = await freshStore();
    expect(later.useLayoutStore.getState().graphVisible).toBe(true);
    expect(later.useLayoutStore.getState().isBlank()).toBe(false);
    // Read that way, not written: the layout keys are as they were.
    expect(localStorage.getItem("psyneuview_layout_graph_visible")).toBe("false");
  });

  it("a model opened through the model store brings the panels, and a Save As doesn't", async () => {
    const { useLayoutStore } = await freshStore();
    const { useModelStore } = await import("./modelStore");
    const hide = () => useLayoutStore.getState().setPanelVisible("graph", false);
    useLayoutStore.getState().setAllowBlank(true);
    hide();

    useModelStore.getState().setFilePath("/models/one.py");
    expect(useLayoutStore.getState().graphVisible).toBe(true);

    hide();
    useModelStore.getState().setFilePath("/models/copy.py", { keepPanels: true });
    expect(useLayoutStore.getState().isBlank()).toBe(true);
  });

  it("a walkthrough started from blank shows its panels and ends on blank, or the graph if the setting went off", async () => {
    const { useLayoutStore } = await freshStore();
    useLayoutStore.getState().setAllowBlank(true);
    useLayoutStore.getState().togglePanel("graph");

    useLayoutStore.getState().showEverythingForWalkthrough();
    const during = useLayoutStore.getState();
    expect([during.codeVisible, during.graphVisible, during.bottomVisible]).toEqual([true, true, true]);
    // A model the walkthrough opens meets panels showing, so nothing changes.
    expect(useLayoutStore.getState().showPanelsForOpen()).toBe(false);
    useLayoutStore.getState().restoreLayoutAfterWalkthrough();
    expect(useLayoutStore.getState().isBlank()).toBe(true);

    useLayoutStore.getState().showEverythingForWalkthrough();
    useLayoutStore.getState().setAllowBlank(false);
    useLayoutStore.getState().restoreLayoutAfterWalkthrough();
    const after = useLayoutStore.getState();
    expect([after.codeVisible, after.graphVisible, after.bottomVisible]).toEqual([false, true, false]);
  });
});

describe("the bottom panel's dock (#533)", () => {
  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, v),
      removeItem: (k: string) => void items.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is the bottom by default", async () => {
    const { useLayoutStore } = await freshStore();
    expect(useLayoutStore.getState().bottomDock).toBe("bottom");
  });

  it("remembers Right, and reads anything else as the bottom", async () => {
    let { useLayoutStore } = await freshStore();
    useLayoutStore.getState().setBottomDock("right");
    expect(localStorage.getItem("psyneuview.layout.bottomDock")).toBe("right");
    ({ useLayoutStore } = await freshStore());
    expect(useLayoutStore.getState().bottomDock).toBe("right");
    localStorage.setItem("psyneuview.layout.bottomDock", "left");
    ({ useLayoutStore } = await freshStore());
    expect(useLayoutStore.getState().bottomDock).toBe("bottom");
  });

  it("keeps the right-hand split apart from the bottom one", async () => {
    const { useLayoutStore, DEFAULT_INNER_SIZES } = await freshStore();
    useLayoutStore.getState().setRightSizes([900, 500]);
    expect(useLayoutStore.getState().rightSizes).toEqual([900, 500]);
    expect(useLayoutStore.getState().innerSizes).toEqual(DEFAULT_INNER_SIZES);
  });
});

describe("Reset panel layout (#582)", () => {
  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, v),
      removeItem: (k: string) => void items.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  async function moved() {
    const store = await freshStore();
    const { usePaletteStore } = await import("./paletteStore");
    const s = () => store.useLayoutStore.getState();
    s().applyPreset("everything");
    s().setOuterSizes([40, 60]);
    s().setInnerSizes([50, 50]);
    s().setRightSizes([70, 30]);
    s().setBottomDock("right");
    const { useLegendAnchorStore } = await import("./legendAnchorStore");
    useLegendAnchorStore.getState().setAnchor({ corner: "br", dx: 30, dy: 40 });
    usePaletteStore.getState().setPanelWidth(360);
    return { ...store, usePaletteStore, useLegendAnchorStore, s };
  }

  it("puts every panel back as on a new install, and forgets the stored layout", async () => {
    const { s, usePaletteStore, useLegendAnchorStore, DEFAULT_OUTER_SIZES, DEFAULT_INNER_SIZES, DEFAULT_RIGHT_SIZES } = await moved();
    s().resetPanelLayout();
    expect(s().codeVisible).toBe(false);
    expect(s().graphVisible).toBe(true);
    expect(s().bottomVisible).toBe(false);
    expect(s().outerSizes).toEqual(DEFAULT_OUTER_SIZES);
    expect(s().innerSizes).toEqual(DEFAULT_INNER_SIZES);
    // The Inspector panel back at the bottom, with its right-hand size forgotten too (#578).
    expect(s().bottomDock).toBe("bottom");
    expect(s().rightSizes).toEqual(DEFAULT_RIGHT_SIZES);
    // The Components panel follows its starting setting: the icon strip by default.
    expect(usePaletteStore.getState().isOpen).toBe(false);
    // The graph's Legend back in its default corner (#593).
    expect(useLegendAnchorStore.getState().anchor).toEqual({ corner: "tl", dx: 12, dy: 12 });
    expect(useLegendAnchorStore.getState().placed).toBeNull();
    // The Components panel's width back to its default (#718).
    expect(usePaletteStore.getState().panelWidth).toBe(260);
    for (const key of [
      "psyneuview_layout_code_visible",
      "psyneuview_layout_graph_visible",
      "psyneuview_layout_bottom_visible",
      "psyneuview_layout_outer_sizes",
      "psyneuview_layout_inner_sizes",
      "psyneuview_layout_right_sizes",
      "psyneuview.layout.bottomDock",
      "psyneuview_palette_open",
      "psyneuview.graph.legendAnchor",
      "psyneuview.components.panelWidth",
    ]) {
      expect(localStorage.getItem(key), key).toBeNull();
    }
    // A reload after the reset reads as a new install.
    const again = await freshStore();
    expect(again.useLayoutStore.getState().codeVisible).toBe(false);
    expect(again.useLayoutStore.getState().outerSizes).toEqual(DEFAULT_OUTER_SIZES);
    expect(again.useLayoutStore.getState().bottomDock).toBe("bottom");
  });

  it("opens the Components panel as its starting setting says", async () => {
    localStorage.setItem("psyneuview.components.start", "open");
    const { s, usePaletteStore } = await moved();
    usePaletteStore.getState().setOpen(false);
    s().resetPanelLayout();
    expect(usePaletteStore.getState().isOpen).toBe(true);
  });

  it("resets every part of the layout it remembers, the Inspector panel's dock included (#578)", async () => {
    const { s, DEFAULT_OUTER_SIZES, DEFAULT_INNER_SIZES, DEFAULT_RIGHT_SIZES, DEFAULT_BOTTOM_DOCK } = await moved();
    s().resetPanelLayout();
    // What a second reset reports is the default layout. A new part of the
    // snapshot fails here until it is named, with its default, so it can't be
    // left out of the reset.
    expect(s().resetPanelLayout()).toEqual({
      code: false,
      graph: true,
      bottom: false,
      palette: false,
      outerSizes: DEFAULT_OUTER_SIZES,
      innerSizes: DEFAULT_INNER_SIZES,
      rightSizes: DEFAULT_RIGHT_SIZES,
      bottomDock: DEFAULT_BOTTOM_DOCK,
      legendAnchor: null,
      componentsWidth: 260,
    });
  });

  it("hands back the layout from before, which restorePanelLayout puts back", async () => {
    const { s, usePaletteStore } = await moved();
    const before = s().resetPanelLayout();
    expect(before).toEqual({
      code: true,
      graph: true,
      bottom: true,
      palette: true,
      outerSizes: [40, 60],
      innerSizes: [50, 50],
      rightSizes: [70, 30],
      bottomDock: "right",
      legendAnchor: { corner: "br", dx: 30, dy: 40 },
      componentsWidth: 360,
    });
    s().restorePanelLayout(before);
    expect(usePaletteStore.getState().panelWidth).toBe(360);
    expect(localStorage.getItem("psyneuview.components.panelWidth")).toBe("360");
    expect(s().codeVisible).toBe(true);
    expect(s().bottomVisible).toBe(true);
    expect(s().outerSizes).toEqual([40, 60]);
    expect(s().innerSizes).toEqual([50, 50]);
    expect(s().rightSizes).toEqual([70, 30]);
    expect(s().bottomDock).toBe("right");
    expect(usePaletteStore.getState().isOpen).toBe(true);
    // Put back as a choice, so it is remembered again.
    expect(localStorage.getItem("psyneuview_layout_code_visible")).toBe("true");
    // #858: the Components panel's open or fold holds for the session only.
    expect(localStorage.getItem("psyneuview_palette_open")).toBeNull();
    expect(localStorage.getItem("psyneuview.layout.bottomDock")).toBe("right");
    const { useLegendAnchorStore } = await import("./legendAnchorStore");
    expect(useLegendAnchorStore.getState().anchor).toEqual({ corner: "br", dx: 30, dy: 40 });
    expect(localStorage.getItem("psyneuview.graph.legendAnchor")).toBe(JSON.stringify({ corner: "br", dx: 30, dy: 40 }));
  });
});
