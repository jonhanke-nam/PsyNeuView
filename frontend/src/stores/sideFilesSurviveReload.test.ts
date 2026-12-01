/**
 * Element names and the side-file list survive a reload of the same file (#538).
 *
 * Most edits (a label, a parameter, a port, a save, a preview) reload the
 * model with only the model and its layout. That used to clear the element
 * names and the side-file list, so the element names and the code editor's
 * "+1 file" badge vanished after every such edit, until the model was opened
 * again. Leaving them out now means "unchanged"; a different model, or an
 * explicit value, still replaces them.
 */

import { beforeEach, describe, expect, it } from "vitest";

import { useModelStore } from "./modelStore";

const MODEL = {
  compositions: [
    {
      kind: "composition",
      varName: "stroop_with_labels",
      name: "stroop_with_labels",
      nodes: [{ varName: "color_input", name: "color_input", type: "ProcessingMechanism" }],
      projections: [],
    },
  ],
  lineMap: {},
};
const NAMES = { color_input: { element_names: ["red_ink", "green_ink"] } };
const BUNDLE = [
  { kind: "source", path: "/m/stroop_with_labels.py" },
  { kind: "labels", path: "/m/stroop_with_labels.elements.yaml" },
] as any;

function openWithSideFiles(path: string) {
  const s = useModelStore.getState();
  s.setFilePath(path);
  s.setSource(`# ${path}`);
  s.loadModelFromServer(MODEL, undefined, NAMES, BUNDLE);
}

describe("side files across a reload (#538)", () => {
  beforeEach(() => {
    useModelStore.setState({
      filePath: "", nodes: [], edges: [], modelError: null, modelErrorLine: null,
      graphIsStale: false, source: "", savedSource: "", modelLabels: null, bundle: [],
    });
  });

  it("keeps the element names and side-file list when an edit reloads the same file", () => {
    openWithSideFiles("/m/stroop_with_labels.py");
    // What a label edit does: the model and layout only.
    useModelStore.getState().loadModelFromServer(MODEL, {});
    const s = useModelStore.getState();
    expect(s.modelLabels).toEqual(NAMES);
    expect(s.bundle).toEqual(BUNDLE);
  });

  it("still takes an explicit 'no element names' on a reload", () => {
    openWithSideFiles("/m/stroop_with_labels.py");
    useModelStore.getState().loadModelFromServer(MODEL, {}, null, []);
    const s = useModelStore.getState();
    expect(s.modelLabels).toBeNull();
    expect(s.bundle).toEqual([]);
  });

  it("does not carry one model's element names to another", () => {
    openWithSideFiles("/m/stroop_with_labels.py");
    const s = useModelStore.getState();
    s.setFilePath("/m/other.py");
    s.setSource("# other");
    s.loadModelFromServer(MODEL);
    expect(useModelStore.getState().modelLabels).toBeNull();
    expect(useModelStore.getState().bundle).toEqual([]);
  });
});
