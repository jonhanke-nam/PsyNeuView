/**
 * Zustand store for graph display settings (toggles for show_graph parity features).
 */

import { create } from "zustand";
import { RENDERING_DEFAULTS } from "@/config/renderingDefaults";
import { loadLayoutDefault } from "@/stores/graphLayoutDefaultStore";

// Show ports (#112): one switch, in the graph toolbar's Advanced Graph View
// Options (#123). Off by default; it
// draws the port dots on the graph and shows the Components panel's Ports
// section. Remembered per browser; a value someone already chose wins.
export const SHOW_PORTS_KEY = "psyneuview.graph.showPorts";

export function loadShowPorts(): boolean {
  try {
    const stored = localStorage.getItem(SHOW_PORTS_KEY);
    return stored === "true";
  } catch {
    return false;
  }
}

function saveShowPorts(v: boolean): void {
  try {
    localStorage.setItem(SHOW_PORTS_KEY, String(v));
  } catch {
    /* storage blocked: the choice lasts this session */
  }
}

export type GraphDirection = "TB" | "BT" | "LR" | "RL";

// Which auto-layout engine arranges the graph (#415). "layered" is the
// original Dagre sugiyama-style DAG (the `direction` setting orients it);
// "radial" and "force" are distinct algorithms that ignore direction.
// "showgraph" reproduces PsyNeuLink's show_graph() arrangement (#19).
export type LayoutStyle = "layered" | "radial" | "force" | "showgraph";

// How single (non-bundled) projection edges are routed between ports.
// Bundled edges sharing a port always fan out as bowed beziers regardless,
// so they stay individually distinguishable (#278).
export type EdgeRouting = "straight" | "smoothstep" | "spline";

// What the edge-style menu calls each one (#1299). Only the labels are plain
// words: the values above are saved in layout files and settings, so they
// keep their original names.
// #122: the toolbar's Elements toggle (a node's type and role tags, its
// function line, a frame's COMPOSITION tag). Off by default, so a node shows
// just its name as show_graph() draws it; a choice made here is remembered per
// browser and wins over the default.
export const NODE_ELEMENTS_KEY = "psyneuview.graph.nodeElements";

function loadShowNodeElements(): boolean {
  try {
    const v = localStorage.getItem(NODE_ELEMENTS_KEY);
    if (v === "true") return true;
    if (v === "false") return false;
  } catch {
    // Storage blocked: the default applies.
  }
  return false;
}

export const EDGE_ROUTING_OPTIONS: { value: EdgeRouting; label: string; hint: string }[] = [
  { value: "straight", label: "Angled", hint: "Straight segments that bend at angles around nodes" },
  { value: "smoothstep", label: "Step", hint: "Horizontal and vertical segments with rounded corners" },
  { value: "spline", label: "Smooth", hint: "Flowing curves" },
];

interface GraphSettings {
  colorByRole: boolean;
  showDimensions: boolean;
  showProjectionNames: boolean;
  showArrowheads: boolean;
  // Granular name visibility (#320). Projection/arrow names are covered by
  // showProjectionNames above; these add structure and element names.
  showNodeNames: boolean;      // structure names (mechanism / composition labels)
  showNodeElements: boolean;   // per-node element names: type/role badges, function name
  edgeRouting: EdgeRouting;
  // #902 (DOF b): bend edges around nodes they would otherwise pass through.
  avoidNodes: boolean;
  // #902 (DOF c): attach edges at the oval boundary facing the other node.
  floatingPorts: boolean;
  // Lever 2: spread the attachment points of edges that share a hub (same
  // source+port fan-out) around the oval so the fan leaves as distinct,
  // de-crowded branches instead of overlapping. Requires floatingPorts.
  bundleEdges: boolean;
  // #955/#956 spacing knobs, tunable live:
  //   edgeLaneGap       — px between parallel/fanned edges (hub spread + bow).
  // The clearance between a line and the nodes it detours is its own
  // setting since #525 (stores/lineNodeGapStore.ts).
  edgeLaneGap: number;
  // Arrow appearance (#319). Global across all projection edges. The line
  // width is its own setting since #107 (stores/edgeLineStore.ts).
  arrowheadSize: number;           // chevron half-length, px
  arrowheadPosition: number;       // fractional position along the path, 0=source .. 1=target
  // #912: node oval border widths (px), parameterized so they can be tuned live
  // + via the runtime rendering-defaults override.
  nodeBorderWidth: number;         // ordinary roles
  nodeBorderWidthEmphasis: number; // INPUT/OUTPUT/CONTROL… (bold roles)
  showController: boolean;
  showLearning: boolean;
  showInactive: boolean;
  showCIMs: boolean;
  showFullTypes: boolean;
  showPortDots: boolean;
  // Flat view (#658): inline every nested composition into a single graph
  // (drill-down view off). Forces a model reload — serialize_composition runs
  // in flat mode — so it lives with the other graph-rebuilding toggles.
  flat: boolean;
  // PyTorch view (#230): the autodiff-flattened graph (AutodiffComposition
  // only). A specialization of `flat`; the two are mutually exclusive in the UI.
  pytorch: boolean;
  // Annotate each node with its execution phase (consideration-set rank),
  // derived from the scheduler's consideration queue (#386). Read-only.
  showExecutionOrder: boolean;
  direction: GraphDirection;
  layoutStyle: LayoutStyle;
  expandedNodes: Set<string>;
  collapsedCompositions: Set<string>;
  // Nested compositions rendered as a framed inset: internals shown, but laid
  // out as an independent mini-graph and treated as one opaque unit by the
  // parent layout (#427). Mutually exclusive with collapsedCompositions.
  insetCompositions: Set<string>;
  // Nested compositions we've already applied the collapse-by-default to.
  // A first-seen guard so the expand toggle (which triggers a model reload)
  // isn't clobbered by re-seeding on every load (#395).
  seededCollapseDefaults: Set<string>;

  // Custom styling
  customRoleColors: Record<string, string> | null;
  customEdgeColors: Record<string, string> | null;

  setColorByRole: (v: boolean) => void;
  setShowDimensions: (v: boolean) => void;
  setShowProjectionNames: (v: boolean) => void;
  setShowArrowheads: (v: boolean) => void;
  setShowNodeNames: (v: boolean) => void;
  setShowNodeElements: (v: boolean) => void;
  setEdgeRouting: (v: EdgeRouting) => void;
  setAvoidNodes: (v: boolean) => void;
  setFloatingPorts: (v: boolean) => void;
  setEdgeLaneGap: (v: number) => void;
  setArrowheadSize: (v: number) => void;
  setArrowheadPosition: (v: number) => void;
  setNodeBorderWidth: (v: number) => void;
  setNodeBorderWidthEmphasis: (v: number) => void;
  setShowController: (v: boolean) => void;
  setShowLearning: (v: boolean) => void;
  setShowInactive: (v: boolean) => void;
  setShowCIMs: (v: boolean) => void;
  setShowFullTypes: (v: boolean) => void;
  setShowPortDots: (v: boolean) => void;
  setFlat: (v: boolean) => void;
  setPytorch: (v: boolean) => void;
  setShowExecutionOrder: (v: boolean) => void;
  setDirection: (v: GraphDirection) => void;
  setLayoutStyle: (v: LayoutStyle) => void;
  toggleExpandedNode: (id: string) => void;
  toggleCollapsedComposition: (id: string) => void;
  toggleInsetComposition: (id: string) => void;
  // Collapse any not-yet-seen nested composition on first load (#395).
  seedDefaultCollapsed: (names: string[]) => void;
  // Forget seeded names so a newly opened file re-applies the default.
  resetCollapseSeed: () => void;
  expandAllNodes: (labels: string[]) => void;
  collapseAllNodes: () => void;
  setCustomRoleColors: (v: Record<string, string> | null) => void;
  setCustomEdgeColors: (v: Record<string, string> | null) => void;
  setBundleEdges: (v: boolean) => void;
}

/**
 * Every view option in the graph toolbar's Show ▾, Nodes ▾, Lines ▾ and
 * Colors ▾ is remembered across launches (#607; until then 2 of 17 were, and
 * nothing said which). One key holds them all; Show ports and Type and role
 * tags keep the keys they already had, so a choice made before stays.
 */
export const VIEW_OPTIONS_KEY = "psyneuview.graph.viewOptions";

export const REMEMBERED_VIEW_OPTIONS = [
  "colorByRole",
  "showDimensions",
  "showProjectionNames",
  "showArrowheads",
  "showNodeNames",
  "edgeRouting",
  "bundleEdges",
  "edgeLaneGap",
  "arrowheadSize",
  "arrowheadPosition",
  "showController",
  "showLearning",
  "showInactive",
  "showCIMs",
  "showFullTypes",
  "showExecutionOrder",
  "customRoleColors",
  "customEdgeColors",
] as const;

type RememberedKey = (typeof REMEMBERED_VIEW_OPTIONS)[number];

const VALID: Record<RememberedKey, (v: unknown) => boolean> = {
  colorByRole: isBool,
  showDimensions: isBool,
  showProjectionNames: isBool,
  showArrowheads: isBool,
  showNodeNames: isBool,
  edgeRouting: (v) => v === "straight" || v === "smoothstep" || v === "spline",
  bundleEdges: isBool,
  edgeLaneGap: isNum,
  arrowheadSize: isNum,
  arrowheadPosition: isNum,
  showController: isBool,
  showLearning: isBool,
  showInactive: isBool,
  showCIMs: isBool,
  showFullTypes: isBool,
  showExecutionOrder: isBool,
  customRoleColors: isColorMap,
  customEdgeColors: isColorMap,
};

function isBool(v: unknown): boolean {
  return typeof v === "boolean";
}
function isNum(v: unknown): boolean {
  return typeof v === "number" && Number.isFinite(v);
}
function isColorMap(v: unknown): boolean {
  return v === null || (typeof v === "object" && Object.values(v as object).every((c) => typeof c === "string"));
}

/** The view options remembered from the last launch, those still valid. */
export function loadViewOptions(): Partial<Pick<GraphSettings, RememberedKey>> {
  try {
    const raw = localStorage.getItem(VIEW_OPTIONS_KEY);
    const saved = raw ? JSON.parse(raw) : null;
    if (!saved || typeof saved !== "object") return {};
    const out: Record<string, unknown> = {};
    for (const k of REMEMBERED_VIEW_OPTIONS) if (k in saved && VALID[k](saved[k])) out[k] = saved[k];
    return out as Partial<Pick<GraphSettings, RememberedKey>>;
  } catch {
    return {};
  }
}

function saveViewOptions(state: GraphSettings): void {
  const out: Record<string, unknown> = {};
  for (const k of REMEMBERED_VIEW_OPTIONS) out[k] = state[k];
  try {
    localStorage.setItem(VIEW_OPTIONS_KEY, JSON.stringify(out));
  } catch {
    // Storage blocked: the choices hold for this page.
  }
}

export const useGraphSettings = create<GraphSettings>((set, get) => ({
  colorByRole: true,
  showDimensions: false,
  showProjectionNames: false,
  showArrowheads: true,
  showNodeNames: true,
  showNodeElements: loadShowNodeElements(),
  // #41: smooth curves by default, matching the default Like show_graph
  // layout's drawing. Node avoidance (`avoidNodes`) works in every style.
  edgeRouting: "spline",
  avoidNodes: true,
  floatingPorts: true,
  bundleEdges: true,
  edgeLaneGap: 16,
  // #912: seeded from the rendering-defaults config (show_graph parity),
  // runtime-overridable via /rendering-defaults.json.
  arrowheadSize: RENDERING_DEFAULTS.arrowheadSize,
  arrowheadPosition: RENDERING_DEFAULTS.arrowheadPosition,
  nodeBorderWidth: RENDERING_DEFAULTS.nodeBorderWidth,
  nodeBorderWidthEmphasis: RENDERING_DEFAULTS.nodeBorderWidthEmphasis,
  // #527: one Learning and one Controller choice for the canvas and the
  // show_graph tab, starting as show_graph starts: controller shown,
  // learning hidden (the canvas says so, with Show learning). With learning
  // shown, no line runs through a learned projection's diamond (#572).
  showController: true,
  showLearning: false,
  showInactive: false,
  showCIMs: false,
  showFullTypes: false,
  showPortDots: loadShowPorts(),
  // #48: open in Nested (all compositions), like show_graph draws nested
  // compositions in place by default.
  flat: true,
  pytorch: false,
  showExecutionOrder: false,
  direction: "BT",
  // Settings ▸ Appearance ▸ Automatic layout (#19).
  layoutStyle: loadLayoutDefault(),
  expandedNodes: new Set<string>(),
  collapsedCompositions: new Set<string>(),
  insetCompositions: new Set<string>(),
  seededCollapseDefaults: new Set<string>(),
  customRoleColors: null,
  customEdgeColors: null,
  // #607: what was chosen last time wins over the defaults above.
  ...loadViewOptions(),

  setColorByRole: (v) => set({ colorByRole: v }),
  setShowDimensions: (v) => set({ showDimensions: v }),
  setShowProjectionNames: (v) => set({ showProjectionNames: v }),
  setShowArrowheads: (v) => set({ showArrowheads: v }),
  setShowNodeNames: (v) => set({ showNodeNames: v }),
  setShowNodeElements: (v) => {
    try {
      localStorage.setItem(NODE_ELEMENTS_KEY, String(v));
    } catch {
      // Storage blocked: the choice holds for this page only.
    }
    set({ showNodeElements: v });
  },
  setEdgeRouting: (v) => set({ edgeRouting: v }),
  setAvoidNodes: (v) => set({ avoidNodes: v }),
  setFloatingPorts: (v) => set({ floatingPorts: v }),
  setBundleEdges: (v) => set({ bundleEdges: v }),
  setEdgeLaneGap: (v) => set({ edgeLaneGap: v }),
  setArrowheadSize: (v) => set({ arrowheadSize: v }),
  setArrowheadPosition: (v) => set({ arrowheadPosition: v }),
  setNodeBorderWidth: (v) => set({ nodeBorderWidth: v }),
  setNodeBorderWidthEmphasis: (v) => set({ nodeBorderWidthEmphasis: v }),
  setShowController: (v) => set({ showController: v }),
  setShowLearning: (v) => set({ showLearning: v }),
  setShowInactive: (v) => set({ showInactive: v }),
  setShowCIMs: (v) => set({ showCIMs: v }),
  setShowFullTypes: (v) => set({ showFullTypes: v }),
  setShowPortDots: (v) => {
    saveShowPorts(v);
    set({ showPortDots: v });
  },
  setFlat: (v) => set({ flat: v }),
  setPytorch: (v) => set({ pytorch: v }),
  setShowExecutionOrder: (v) => set({ showExecutionOrder: v }),
  setDirection: (v) => set({ direction: v }),
  // #41: Like show_graph draws curves, so choosing it switches edges to
  // Smooth. Other layouts leave the edge style as it is.
  // #607 B6: picking Standard (Like show_graph) no longer switches the line
  // style to Smooth: the Line style chosen in Lines ▾ stays. Smooth is still
  // the default line style, as Standard is the default arrangement.
  setLayoutStyle: (v) => set({ layoutStyle: v }),
  toggleExpandedNode: (id) => {
    const next = new Set(get().expandedNodes);
    if (next.has(id)) next.delete(id); else next.add(id);
    set({ expandedNodes: next });
  },
  toggleCollapsedComposition: (id) => {
    const next = new Set(get().collapsedCompositions);
    if (next.has(id)) {
      next.delete(id);
      set({ collapsedCompositions: next });
    } else {
      next.add(id);
      // Collapsed and inset are mutually exclusive display modes.
      const inset = new Set(get().insetCompositions);
      inset.delete(id);
      set({ collapsedCompositions: next, insetCompositions: inset });
    }
  },
  toggleInsetComposition: (id) => {
    const next = new Set(get().insetCompositions);
    if (next.has(id)) {
      next.delete(id);
      set({ insetCompositions: next });
    } else {
      next.add(id);
      // Inset and collapsed are mutually exclusive display modes.
      const collapsed = new Set(get().collapsedCompositions);
      collapsed.delete(id);
      set({ insetCompositions: next, collapsedCompositions: collapsed });
    }
  },
  seedDefaultCollapsed: (names) => {
    const seeded = get().seededCollapseDefaults;
    const fresh = names.filter((n) => !seeded.has(n));
    if (fresh.length === 0) return;
    const nextCollapsed = new Set(get().collapsedCompositions);
    const nextSeeded = new Set(seeded);
    for (const n of fresh) { nextCollapsed.add(n); nextSeeded.add(n); }
    set({ collapsedCompositions: nextCollapsed, seededCollapseDefaults: nextSeeded });
  },
  resetCollapseSeed: () => set({ seededCollapseDefaults: new Set<string>() }),
  expandAllNodes: (labels) => {
    set({ expandedNodes: new Set(labels) });
  },
  collapseAllNodes: () => {
    set({ expandedNodes: new Set<string>() });
  },
  setCustomRoleColors: (v) => set({ customRoleColors: v }),
  setCustomEdgeColors: (v) => set({ customEdgeColors: v }),
}));

// #607: remember the view options whenever one of them changes.
useGraphSettings.subscribe((state, prev) => {
  if (REMEMBERED_VIEW_OPTIONS.some((k) => state[k] !== prev[k])) saveViewOptions(state);
});
