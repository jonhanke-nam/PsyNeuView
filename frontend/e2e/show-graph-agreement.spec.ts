/**
 * Like show_graph agrees with show_graph, in every view (#34).
 *
 * Opens each bundled model (reference models and demos) in each view the
 * view menu offers (flattened, every composition, PyTorch), and in the full
 * batch also with its compositions folded and with each of show_graph's
 * options (Controller, Learning, CIMs) flipped; lays it out Like show_graph, and compares the
 * canvas with show_graph's own picture: the description the app fetched,
 * laid out here by the same Graphviz. It scores
 *   - nodes show_graph draws (matched / total),
 *   - rows: pairs of nodes whose above / level / below relation agrees,
 *   - order: pairs on one show_graph row whose left/right order agrees,
 *   - edges drawn along show_graph's course,
 *   - shapes (#385): each node's shape kind is show_graph's (a circle where
 *     show_graph draws a circle), and its width-to-height ratio within 5% of
 *     show_graph's,
 *   - outlines (#812): each node's color, and whether its line is heavy,
 *   - self-loops (#771): each loop on show_graph's side of its node, and
 *     about its size (how far it reaches out, as a share of the radius),
 *   - lines (#771): how far each strays from show_graph's course, its
 *     sharpest corner, and how many curve pieces it is drawn in,
 *   - overlapping boxes, and anything cut off after Fit.
 *
 * The full batch writes `agreement.json`, `agreement.md` and numbered
 * side-by-side sheets (canvas left, show_graph right) to
 * `test-results/show-graph-agreement/` — run it before a release and look at
 * the sheets. The @ci test holds a few representative models to thresholds.
 */
import { mutatingTest as test, expect, closePalette, layoutStyleControl } from "./test-base";
import {
  REFERENCE_MODELS,
  drawnOutlines,
  drawnShapes,
  enterView,
  loaded,
  modelBuildsDone,
  openModel,
  settledBoxes,
  toggleOption,
  views,
} from "./showGraphViews";
import type { Page, Response } from "@playwright/test";
import { Graphviz } from "@hpcc-js/wasm-graphviz";
import { mkdirSync, writeFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { coursePieces, placementFromGraphviz, sampleCourse } from "../src/utils/showGraphLayout";
import { asGraphvizDrawsIt } from "../src/utils/graphvizColours";
import {
  measureAgreement,
  measureCourses,
  measureSelfLoops,
  measureShapes,
  share,
  type Agreement,
  type Box,
  type DrawnCourse,
  type DrawnLoop,
  type LinePiece,
} from "../src/utils/layoutAgreement";
import { shapeFromShowGraph } from "../src/utils/nodeShape";
import { measureOutlines, outlinesFromGraphviz } from "../src/utils/outlineAgreement";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, "..", "test-results", "show-graph-agreement");

// Every bundled model: the reference models and the demos (29), relative to
// backend/. Results name a model by its file name.
const DEMOS = [
  "autodiff_feedforward.py",
  "bistable_attractor.py",
  "conflict_monitoring.py",
  "constructing_compositions.py",
  "customization.py",
  "dynamics_of_execution.py",
  "ego_coffee_shop.py",
  "elaborate_configurations.py",
  "episodic_memory.py",
  "feedforward_network.py",
  "hebbian_learning.py",
  "hopfield_network.py",
  "iscci_model.py",
  "logic_gate_network.py",
  "nested_compositions.py",
  "neural_network_with_ddm.py",
  "pretrained_stroop.py",
  "rumelhart_semantic_network.py",
  "scheduling_demo.py",
  "simple_configurations.py",
  "simple_stroop_learn.py",
  "simple_stroop.py",
  "stroop_basic.py",
  "stroop_with_control.py",
  "td_learning.py",
  "vectors_and_matrices.py",
  "xor_learning.py",
].map((f) => `demos/${f}`);
const ALL_MODELS = [...REFERENCE_MODELS, ...DEMOS];

interface ViewResult extends Omit<Agreement, "overlaps"> {
  model: string;
  view: string;
  overlaps: string[];
  /**
   * Edges show_graph draws between two different canvas nodes, and how many of
   * them the canvas draws along its course; the rest by name. Self-loops are
   * counted apart: the canvas places them itself, and `loops` compares them.
   */
  courses: { drawn: number; showGraph: number; missing: string[]; selfLoops: number };
  /** Nodes whose shape kind and proportions are show_graph's (#385), and the rest by name. */
  shapes: { agree: number; nodes: number; off: string[] };
  /** Nodes outlined in show_graph's color, heavy where its line is (#812), and the rest by name. */
  outlines: { agree: number; nodes: number; off: string[] };
  /** Self-loops drawn on both, how many are on show_graph's side and about its size, and the rest by name (#771). */
  loops: ReturnType<typeof measureSelfLoops>;
  /**
   * The lines drawn on show_graph's courses (#771): the farthest any strays
   * (canvas units), the sharpest corner (degrees), the most pieces, and each
   * line past the limits by name.
   */
  lines: ReturnType<typeof measureCourses>;
  cutOff: string[];
  /** A composition frame's buttons that something else sits on top of (#71). */
  covered: string[];
  /** The view opened in Custom, on positions saved for it. */
  savedLayout: boolean;
  /** Anything else found on the way, e.g. a control a node covers. */
  notes?: string[];
  /** Why there is nothing to compare, when there isn't. */
  error?: string;
}

type Captured = { dot: string };

/**
 * Every show_graph description the page fetches, as it arrives, and every
 * refusal (with its message), each tagged with how many descriptions had
 * arrived before it.
 */
function captureShowGraph(page: Page): {
  all: Captured[];
  refused: { at: number; detail: string }[];
  settle: () => Promise<void>;
} {
  const all: Captured[] = [];
  const refused: { at: number; detail: string }[] = [];
  const pending: Promise<void>[] = [];
  page.on("response", (r: Response) => {
    if (!r.url().includes("/api/model/show-graph") || r.request().method() !== "POST") return;
    pending.push(
      r
        .json()
        .then((b: { dot?: string; detail?: string }) => {
          if (r.ok() && b.dot) all.push({ dot: b.dot });
          else if (!r.ok()) refused.push({ at: all.length, detail: `${r.status()} ${b.detail ?? ""}`.trim() });
        })
        .catch(() => {}),
    );
  });
  return { all, refused, settle: () => Promise.all(pending).then(() => {}) };
}

const layoutSelect = (page: Page) => layoutStyleControl(page);
async function cutOffAfterFit(page: Page): Promise<string[]> {
  const canvas = page.getByTestId("graph-canvas");
  const pane = (await canvas.locator(".react-flow").boundingBox())!;
  const drawn = await canvas.locator(".react-flow__node, .react-flow__edge-path").evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { id: el.closest("[data-id]")?.getAttribute("data-id") ?? "", x0: r.left, y0: r.top, x1: r.right, y1: r.bottom };
    }),
  );
  return drawn
    .filter((r) => r.x0 < pane.x - 1 || r.y0 < pane.y - 1 || r.x1 > pane.x + pane.width + 1 || r.y1 > pane.y + pane.height + 1)
    .map((r) => r.id);
}

/**
 * Fold every open composition (`fold`), or open every folded one. Returns how
 * many it changed, and each button a node covered: a person couldn't press
 * it, so that is a finding, but it is pressed anyway to carry on measuring.
 */
async function setFolded(page: Page, fold: boolean): Promise<{ changed: number; covered: string[] }> {
  const name = fold ? /^Collapse composition / : /^Expand composition /;
  const covered: string[] = [];
  let changed = 0;
  // Folding an outer composition hides its inner ones' buttons; opening it
  // shows them again, still in the state they were left in.
  for (; changed < 12; changed++) {
    const button = page.getByTestId("graph-canvas").getByRole("button", { name }).first();
    if (!(await button.isVisible().catch(() => false))) break;
    const label = (await button.getAttribute("aria-label")) ?? "";
    const pressed = Promise.all([loaded(page), button.click({ timeout: 3000 })]);
    try {
      await pressed;
    } catch {
      // Where the click would land, what's on top?
      const onTop = await button.evaluate((b) => {
        const r = b.getBoundingClientRect();
        const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return el?.closest("[data-id]")?.getAttribute("data-id") ?? el?.tagName ?? "?";
      });
      covered.push(`${label} is covered by ${onTop}`);
      await Promise.all([loaded(page), button.dispatchEvent("click")]);
    }
    await settledBoxes(page);
  }
  return { changed, covered };
}

/**
 * Each composition frame button (Focus, Inset, Collapse, Expand) that a press
 * at its middle wouldn't reach, and what is on top of it (#71).
 */
async function coveredControls(page: Page): Promise<string[]> {
  return page
    .getByTestId("graph-canvas")
    .getByRole("button", { name: / composition / })
    .evaluateAll((buttons) =>
      buttons.flatMap((b) => {
        const r = b.getBoundingClientRect();
        const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (el && b.contains(el)) return [];
        const onTop = el?.closest("[data-id]")?.getAttribute("data-id") ?? el?.tagName ?? "?";
        return [`${b.getAttribute("aria-label")} is covered by ${onTop}`];
      }),
    );
}

/** The canvas's self-loops, each with its node's box, in screen pixels (#771). */
async function drawnLoops(page: Page): Promise<Map<string, DrawnLoop>> {
  const read = await page.getByTestId("graph-canvas").evaluate((canvas) =>
    Array.from(canvas.querySelectorAll<SVGPathElement>('path.react-flow__edge-path[data-self-loop="true"]')).flatMap((p) => {
      const node = (p.getAttribute("data-ends") ?? "").split("\u0000")[0];
      const el = canvas.querySelector(`.react-flow__node[data-id="${CSS.escape(node)}"]`);
      const m = p.getScreenCTM();
      if (!el || !m) return [];
      const r = el.getBoundingClientRect();
      const len = p.getTotalLength();
      const points = Array.from({ length: 41 }, (_, k) => {
        const q = p.getPointAtLength((len * k) / 40).matrixTransform(m);
        return { x: q.x, y: q.y };
      });
      return [[node, { box: { x: r.left, y: r.top, w: r.width, h: r.height }, points }] as const];
    }),
  );
  return new Map(read);
}

/** The lines drawn on show_graph's courses, and the nodes' boxes, in canvas units (#771). */
async function drawnCourses(page: Page): Promise<{ lines: DrawnCourse[]; boxes: Map<string, Box> }> {
  const read = await page.getByTestId("graph-canvas").evaluate((canvas) => {
    const view = canvas.querySelector(".react-flow__viewport")!;
    const { a: zoom, e: left, f: top } = new DOMMatrix(getComputedStyle(view).transform);
    const pane = canvas.querySelector(".react-flow")!.getBoundingClientRect();
    return {
      lines: Array.from(canvas.querySelectorAll<SVGPathElement>("path.pnv-edge-showgraph")).map((p) => ({
        ends: p.getAttribute("data-showgraph-ends") ?? "",
        straightened: p.getAttribute("data-straightened") === "true",
        numbers: (p.getAttribute("d")?.match(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi) ?? []).map(Number),
      })),
      boxes: Array.from(canvas.querySelectorAll(".react-flow__node:not(.react-flow__node-compositionNode)")).map((n) => {
        const r = n.getBoundingClientRect();
        return [
          n.getAttribute("data-id") ?? "",
          { x: (r.left - pane.left - left) / zoom, y: (r.top - pane.top - top) / zoom, w: r.width / zoom, h: r.height / zoom },
        ] as const;
      }),
    };
  });
  // "M x y" then "C" with three points for each piece (piecesPath).
  const pieces = (v: number[]): LinePiece[] => {
    const at = (k: number) => ({ x: v[2 * k], y: v[2 * k + 1] });
    return Array.from({ length: (v.length / 2 - 1) / 3 }, (_, i): LinePiece => [at(3 * i), at(3 * i + 1), at(3 * i + 2), at(3 * i + 3)]);
  };
  return {
    lines: read.lines.map(({ ends, straightened, numbers }) => ({ ends, straightened, pieces: pieces(numbers) })),
    boxes: new Map(read.boxes),
  };
}

/** Lay the canvas out like show_graph as it stands, and score it. */
async function measureCurrent(
  page: Page,
  gv: Graphviz,
  captured: ReturnType<typeof captureShowGraph>,
  model: string,
  label: string,
  since: number,
  from: number,
  savedLayout: boolean,
): Promise<{ result: ViewResult; canvasPng: Buffer; svg: string }> {
  const layout = layoutSelect(page);
  if ((await layout.inputValue()) !== "showgraph") await layout.selectOption("showgraph");
  // show_graph's description arrives, then the relayout lands. A view that
  // draws the same graph as the last one (the PyTorch view, often) reuses the
  // layout the app already has, and fetches nothing.
  await expect
    .poll(() => captured.all.length, { timeout: 15000 })
    .toBeGreaterThan(from)
    .catch(() => {});
  // Picking the style also rebuilds the model with show_graph's options, and
  // that answer can land seconds after the description: the canvas is drawn
  // again then, its lines on show_graph's courses only once it is (#931).
  await modelBuildsDone(page);
  await captured.settle();
  await settledBoxes(page, { edges: true });
  await page.getByTestId("graph-canvas").locator(".react-flow__controls-fitview").click();
  const drawn = await settledBoxes(page, { edges: true });

  // The app keeps whichever description drew more of its nodes (it asks again
  // with learning shown when show_graph missed some); so does this, among
  // those fetched since the model opened, the latest winning a tie.
  // A refusal since this view was entered: the app shows the Layered
  // stand-in, with a notice, so there is nothing of show_graph's to compare.
  const refusal = captured.refused.find((x) => x.at >= from);
  let best: { placement: ReturnType<typeof placementFromGraphviz>; dot: string } | null = null;
  // As the canvas lays it out: show_graph's description as given (#987).
  for (const { dot } of (refusal ? [] : captured.all.slice(since).reverse()).map((c) => ({ dot: c.dot }))) {
    const placement = placementFromGraphviz(JSON.parse(gv.layout(dot, "json", "dot")), "");
    const hits = [...drawn.keys()].filter((n) => placement.nodes.has(n)).length;
    const bestHits = best ? [...drawn.keys()].filter((n) => best!.placement.nodes.has(n)).length : -1;
    if (hits > bestHits) best = { placement, dot };
  }
  const reference = best?.placement.nodes ?? new Map();
  const agreement = measureAgreement(drawn, reference);
  const names = new Set(drawn.keys());
  const between = (best?.placement.edges ?? []).filter((e) => names.has(e.tail) && names.has(e.head));
  const selfLoops = between.filter((e) => e.tail === e.head).length;
  // Each edge drawn on show_graph's course names that edge's ends; for an
  // edge into an open frame, the member inside (#73).
  const curved = await page
    .getByTestId("graph-canvas")
    .locator("path.pnv-edge-showgraph")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-showgraph-ends") ?? ""));
  const unclaimed = [...curved];
  const missing: string[] = [];
  for (const e of between) {
    if (e.tail === e.head) continue;
    const i = unclaimed.indexOf(`${e.tail}\u0000${e.head}`);
    if (i >= 0) unclaimed.splice(i, 1);
    else missing.push(`${e.tail} → ${e.head}`);
  }

  // #771: each self-loop against show_graph's, by node.
  const referenceLoops = new Map<string, DrawnLoop>();
  for (const e of between) {
    const n = e.tail === e.head ? best!.placement.nodes.get(e.tail) : undefined;
    if (n) referenceLoops.set(e.tail, { box: { x: n.x - n.w / 2, y: n.y - n.h / 2, w: n.w, h: n.h }, points: sampleCourse(e.spline, e.tip) });
  }
  const loops = measureSelfLoops(await drawnLoops(page), referenceLoops);

  // #771: each line against show_graph's course for it.
  const courses = await drawnCourses(page);
  const lines = measureCourses(
    courses.lines,
    courses.boxes,
    between.filter((e) => e.tail !== e.head).map((e) => ({ ends: `${e.tail}\u0000${e.head}`, pieces: coursePieces(e.spline, e.tip) })),
    reference,
  );

  const shapes = measureShapes(await drawnShapes(page), reference, shapeFromShowGraph);
  const outlines = measureOutlines(
    await drawnOutlines(page),
    best ? outlinesFromGraphviz(JSON.parse(gv.layout(best.dot, "json", "dot"))) : new Map(),
  );

  const result: ViewResult = {
    model: path.basename(model),
    view: label,
    ...agreement,
    overlaps: agreement.overlaps.map(([a, b]) => `${a} / ${b}`),
    courses: { drawn: between.length - selfLoops - missing.length, showGraph: between.length - selfLoops, missing, selfLoops },
    shapes,
    outlines,
    loops,
    lines,
    cutOff: await cutOffAfterFit(page),
    covered: await coveredControls(page),
    savedLayout,
    ...(refusal ? { error: `show_graph refused: ${refusal.detail.slice(0, 200)}` } : {}),
    ...(!best && !refusal ? { error: "no show_graph description fetched" } : {}),
  };
  const canvasPng = await page.getByTestId("graph-canvas").locator(".react-flow").screenshot();
  // Graphviz leaves colour names in its SVG, which the sheet's browser would
  // read from the CSS table; show_graph's PDF draws the X11 values (#424).
  const svg = best ? asGraphvizDrawsIt(gv.layout(best.dot, "svg", "dot")) : "<p>No show_graph description.</p>";
  return { result, canvasPng, svg };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

function summaryLine(r: ViewResult): string {
  return (
    `nodes ${r.matched}/${r.nodes} · rows ${pct(share(r.rows))} · order ${pct(share(r.order))} · ` +
    `courses ${r.courses.drawn}/${r.courses.showGraph}` +
    (r.courses.selfLoops ? ` (+${r.courses.selfLoops} self-loops)` : "") +
    (r.courses.missing.length ? ` — not drawn: ${r.courses.missing.join(", ")}` : "") +
    ` · shapes ${r.shapes.agree}/${r.shapes.nodes}` +
    (r.shapes.off.length ? ` — not show_graph's: ${r.shapes.off.join(", ")}` : "") +
    ` · outlines ${r.outlines.agree}/${r.outlines.nodes}` +
    (r.outlines.off.length ? ` — not show_graph's: ${r.outlines.off.join(", ")}` : "") +
    (r.loops.loops ? ` · self-loops: side ${r.loops.side}/${r.loops.loops}, size ${r.loops.size}/${r.loops.loops}` : "") +
    (r.loops.offSide.length || r.loops.offSize.length ? ` — ${[...r.loops.offSide, ...r.loops.offSize].join(", ")}` : "") +
    ` · lines: at most ${r.lines.stray.toFixed(1)} units off, ${r.lines.corner.toFixed(1)}° corner, ${r.lines.pieces} pieces` +
    (r.lines.off.length ? ` — ${r.lines.off.join("; ")}` : "") +
    ` · overlaps ${r.overlaps.length} · cut off ${r.cutOff.length}` +
    (r.covered.length ? ` · ${r.covered.join("; ")}` : "") +
    (r.savedLayout ? " · had a saved layout" : "") +
    (r.notes?.length ? ` · ${r.notes.join("; ")}` : "") +
    (r.error ? ` · ${r.error}` : "")
  );
}

async function writeSheet(page: Page, n: number, r: ViewResult, canvasPng: Buffer, svg: string) {
  const sheet = await page.context().newPage();
  await sheet.setViewportSize({ width: 2400, height: 900 });
  await sheet.setContent(`<!doctype html><html><body style="margin:0;font:14px system-ui;background:#fff;color:#222">
    <div style="padding:10px 16px;border-bottom:1px solid #ccc"><b>${n}. ${r.model} — ${r.view}</b><br>${summaryLine(r)}</div>
    <div style="display:flex;gap:16px;padding:16px;align-items:flex-start">
      <div style="flex:1"><div>PsyNeuView, Like show_graph</div>
        <img style="max-width:100%;border:1px solid #ccc" src="data:image/png;base64,${canvasPng.toString("base64")}"></div>
      <div style="flex:1"><div>show_graph</div><div style="border:1px solid #ccc">${svg.replace(/<svg width="[^"]*" height="[^"]*"/, '<svg style="max-width:100%;height:auto"')}</div></div>
    </div></body></html>`);
  await sheet.screenshot({ path: path.join(OUT_DIR, `sheet-${String(n).padStart(2, "0")}.png`), fullPage: true });
  await sheet.close();
}

const failed = (model: string, view: string, e: unknown): ViewResult => ({
  model: path.basename(model),
  view,
  nodes: 0,
  matched: 0,
  unmatched: [],
  rows: { agree: 0, pairs: 0 },
  order: { agree: 0, pairs: 0 },
  overlaps: [],
  courses: { drawn: 0, showGraph: 0, missing: [], selfLoops: 0 },
  shapes: { agree: 0, nodes: 0, off: [] },
  outlines: { agree: 0, nodes: 0, off: [] },
  loops: { loops: 0, side: 0, size: 0, offSide: [], offSize: [] },
  lines: { lines: 0, stray: 0, corner: 0, pieces: 0, off: [] },
  cutOff: [],
  covered: [],
  savedLayout: false,
  error: String(e).split("\n")[0],
});

// show_graph's options, each measured flipped from its default on a model's
// first view, then flipped back.
const OPTIONS = [
  { label: "Controller", variant: "Controller hidden" },
  { label: "Learning", variant: "Learning shown" },
  { label: "CIMs", variant: "CIMs shown" },
];

/**
 * Measure each model in each view. With `variants`, also with its open
 * compositions folded, and with each show_graph option flipped (or just
 * those `options` gives for the model). `fold` asks for the folded step for
 * a model without the other variants.
 */
async function runBatch(
  page: Page,
  models: string[],
  {
    sheets,
    variants,
    options = () => (variants ? OPTIONS : []),
    fold = () => variants,
  }: {
    sheets: boolean;
    variants: boolean;
    options?: (model: string) => typeof OPTIONS;
    fold?: (model: string) => boolean;
  },
): Promise<ViewResult[]> {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/");
  await closePalette(page);
  const gv = await Graphviz.load();
  const captured = captureShowGraph(page);
  const results: ViewResult[] = [];
  const record = async (
    model: string,
    label: string,
    measure: () => Promise<{ result: ViewResult; canvasPng: Buffer; svg: string }>,
  ) => {
    try {
      const { result, canvasPng, svg } = await measure();
      results.push(result);
      if (sheets) await writeSheet(page, results.length, result, canvasPng, svg);
    } catch (e) {
      // One view that can't be measured shouldn't hide the rest.
      results.push(failed(model, label, e));
    }
  };
  for (const model of models) {
    const since = captured.all.length;
    try {
      await openModel(page, model);
    } catch (e) {
      results.push(failed(model, "opening", e));
      continue;
    }
    const all = await views(page);
    for (const [i, view] of all.entries()) {
      let savedLayout = false;
      const from = captured.all.length;
      try {
        savedLayout = await enterView(page, view);
      } catch (e) {
        results.push(failed(model, view.label, e));
        continue;
      }
      await record(model, view.label, () =>
        measureCurrent(page, gv, captured, model, view.label, since, from, savedLayout),
      );

      // A view that opens with compositions folded: open them too, so the
      // edges that cross a frame are measured (#73). They stay open.
      const opened = `${view.label} · compositions open`;
      try {
        const before = captured.all.length;
        const { changed, covered } = await setFolded(page, false);
        if (changed > 0) {
          await record(model, opened, async () => {
            const m = await measureCurrent(page, gv, captured, model, opened, since, before, false);
            if (covered.length) m.result.notes = [...(m.result.notes ?? []), ...covered];
            return m;
          });
        }
      } catch (e) {
        results.push(failed(model, opened, e));
      }
      if (fold(model)) {
        const folded = `${view.label} · compositions folded`;
        try {
          const before = captured.all.length;
          const { changed, covered } = await setFolded(page, true);
          if (changed > 0) {
            await record(model, folded, async () => {
              const m = await measureCurrent(page, gv, captured, model, folded, since, before, false);
              if (covered.length) m.result.notes = [...(m.result.notes ?? []), ...covered];
              return m;
            });
            await setFolded(page, false);
            // Folding in a flattened view shows the model nested (#323): go
            // back to the view, so what follows is measured where it says.
            await enterView(page, view);
          }
        } catch (e) {
          results.push(failed(model, folded, e));
        }
      }

      if (i > 0) continue;
      for (const option of options(model)) {
        const label = `${view.label} · ${option.variant}`;
        try {
          const before = captured.all.length;
          await toggleOption(page, option.label);
          await record(model, label, () =>
            measureCurrent(page, gv, captured, model, label, since, before, false),
          );
          await toggleOption(page, option.label);
        } catch (e) {
          results.push(failed(model, label, e));
        }
      }
    }
  }
  return results;
}

function writeReport(results: ViewResult[]) {
  writeFileSync(path.join(OUT_DIR, "agreement.json"), JSON.stringify(results, null, 2));
  const rows = results.map(
    (r, i) =>
      `| ${i + 1} | ${r.model.replace(/\.py$/, "")} | ${r.view} | ${r.matched}/${r.nodes} | ${pct(share(r.rows))} | ` +
      `${pct(share(r.order))} | ${r.courses.drawn}/${r.courses.showGraph} | ${r.courses.selfLoops ? `side ${r.loops.side}/${r.courses.selfLoops}, size ${r.loops.size}/${r.courses.selfLoops}` : "0"} | ` +
      `${r.lines.stray.toFixed(1)} | ${r.lines.corner.toFixed(1)} | ${r.lines.pieces} | ${r.shapes.agree}/${r.shapes.nodes} | ${r.outlines.agree}/${r.outlines.nodes} | ${r.overlaps.length} | ${r.cutOff.length} | ` +
      `${[...r.courses.missing.map((m) => `not drawn: ${m}`), ...r.shapes.off.map((s) => `shape: ${s}`), ...r.outlines.off.map((s) => `outline: ${s}`), ...[...r.loops.offSide, ...r.loops.offSize].map((s) => `self-loop: ${s}`), ...r.lines.off.map((s) => `line: ${s}`), ...r.covered, ...(r.savedLayout ? ["had a saved layout"] : []), ...(r.notes ?? []), ...(r.error ? [r.error] : [])].join("; ")} |`,
  );
  writeFileSync(
    path.join(OUT_DIR, "agreement.md"),
    [
      "| # | Model | View | Nodes | Rows | Order | Courses | Self-loops | Farthest off course (units) | Sharpest corner (degrees) | Most pieces | Shapes | Outlines | Overlaps | Cut off | Notes |",
      "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|",
      ...rows,
      "",
    ].join("\n"),
  );
}

// The whole matrix, with review sheets: before a release.
test("every bundled model, every view: agreement with show_graph", async ({ page }) => {
  test.setTimeout(90 * 60_000);
  mkdirSync(OUT_DIR, { recursive: true });
  // PNV_AGREEMENT_MODELS=demos/a.py,reference_models/b.py narrows the batch
  // while working on a gap.
  const only = process.env.PNV_AGREEMENT_MODELS?.split(",").filter(Boolean);
  const results = await runBatch(page, only?.length ? only : ALL_MODELS, { sheets: true, variants: true });
  writeReport(results);
  for (const r of results) console.log(`${r.model} — ${r.view}: ${summaryLine(r)}`);
});

// Representative models, held to thresholds in CI: the basic Stroop, EGO in
// each of its views (nested, flattened, PyTorch), a learning model, Cohen &
// Huston's horse race for its four self-loops (#771), and a composition open
// inside another, with edges crossing its frame (#73). Node
// shapes are held in CI by show-graph-shapes.spec.ts, on every reference
// model and view (#385); here the shape score is reported only.
const REPRESENTATIVE = [
  ...["stroop_reference_basic.py", "Giallanza2024_ego_study2.py", "MontagueDayanSejnowski96.py", "Cohen_Huston1994_horse_race.py"].map(
    (f) => `reference_models/${f}`,
  ),
  "demos/nested_compositions.py",
];

// Edges show_graph draws that the canvas doesn't yet, each with its issue.
// Listed exactly, so a fix shows up here as well as a new gap.
const KNOWN_MISSING: Record<string, string[]> = {};

// Nodes not outlined as show_graph outlines them, each with its issue, listed
// exactly as above. A folded composition is pink in show_graph unless it is
// an input or output; PsyNeuView draws compositions in its own colors, an
// open question on #306 (backend/tests/test_show_graph_palette.py).
const KNOWN_OUTLINES: Record<string, string[]> = {
  "nested_compositions.py — outer_comp": ["inner_comp: #000000, show_graph #ffc0cb"],
};

// Lines moved off show_graph's course on purpose, each with its reason. On
// the horse race, show_graph draws the loop's four nodes on one row (#987),
// and its TASK → WORDS HIDDEN arc passes closer to a node in between than the
// line-to-node gap (Settings ▸ Appearance, 8 by default), so the canvas bows
// it clear (nothing hidden, #525). The distance is not pinned, only the line.
const BOWED_CLEAR: Record<string, RegExp[]> = {
  "Cohen_Huston1994_horse_race.py — the model": [/^TASK → WORDS HIDDEN: \d+(\.\d+)? units off show_graph's course$/],
};

// Self-loops on another side than show_graph's, on purpose (#771). On the
// horse race show_graph draws the loop's four nodes on one row (#987), and
// TASK's two lines to COLORS HIDDEN, its neighbour on the right, leave TASK's
// right side where its loop would open: show_graph's own loop runs along both,
// and so would ours at any size down to half (nothing hidden, #389). On the
// left it touches nothing. Measured in showGraphMatchesShowGraph.test.ts.
const LOOPS_ELSEWHERE: Record<string, string[]> = {
  "Cohen_Huston1994_horse_race.py": ["TASK: left, show_graph right"],
};

test("representative models agree with show_graph in every view", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(8 * 60_000); // About 3 minutes locally, with the EGO fold steps (#323).
  // EGO with CIMs shown: that reloads the same graph, so nothing fetches or
  // re-applies the layout, and it has to survive the reload as it is (#34).
  // EGO folded in each view: a fold in the flattened or PyTorch view shows it
  // nested, and the layout has to follow show_graph there too (#323).
  const ego = (model: string) => model.includes("ego_study2");
  const results = await runBatch(page, REPRESENTATIVE, {
    sheets: false,
    variants: false,
    options: (model) => (ego(model) ? OPTIONS.filter((o) => o.label === "CIMs") : []),
    fold: ego,
  });
  for (const r of results) console.log(`${r.model} — ${r.view}: ${summaryLine(r)}`);
  expect(results.length, "views measured").toBeGreaterThanOrEqual(REPRESENTATIVE.length + 2);
  // The fold step ran for EGO in the flattened and PyTorch views (#323).
  for (const view of ["Nested (all compositions)", "PyTorch view"]) {
    expect(
      results.some((r) => r.model === "Giallanza2024_ego_study2.py" && r.view === `${view} · compositions folded`),
      `EGO folded in ${view} measured`,
    ).toBe(true);
  }
  for (const r of results) {
    const where = `${r.model} — ${r.view}`;
    expect(r.error, where).toBeUndefined();
    expect(r.unmatched, `${where}: nodes show_graph doesn't draw`).toEqual([]);
    expect(share(r.rows), `${where}: rows`).toBe(1);
    expect(share(r.order), `${where}: left-to-right order`).toBe(1);
    expect(r.overlaps, `${where}: overlapping boxes`).toEqual([]);
    expect(r.cutOff, `${where}: cut off after Fit`).toEqual([]);
    expect(r.covered, `${where}: frame buttons something sits on`).toEqual([]);
    expect(r.outlines.off, `${where}: nodes not in show_graph's color and line width`).toEqual(KNOWN_OUTLINES[where] ?? []);
    expect(r.courses.missing, `${where}: show_graph edges not drawn on its course`).toEqual(KNOWN_MISSING[where] ?? []);
    expect(r.lines.lines, `${where}: every line on show_graph's course measured`).toBe(r.courses.drawn);
    const bowed = BOWED_CLEAR[where] ?? [];
    expect(
      r.lines.off.filter((l) => !bowed.some((re) => re.test(l))),
      `${where}: lines off show_graph's course, with a corner, or in many pieces`,
    ).toEqual([]);
    expect(r.loops.loops, `${where}: every self-loop show_graph draws is drawn`).toBe(r.courses.selfLoops);
    expect(r.loops.offSide, `${where}: self-loops not on show_graph's side`).toEqual(LOOPS_ELSEWHERE[r.model] ?? []);
    expect(r.loops.offSize, `${where}: self-loops not about show_graph's size`).toEqual([]);
  }
});
