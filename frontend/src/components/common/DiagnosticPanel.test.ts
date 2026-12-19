/**
 * The status bar under the toolbar (#109, #605): amber only when there is
 * something to act on, the viewed composition's counts with correct
 * singulars, a yellow "⚠ 1" for warnings in either style, a red "Didn't
 * build" that keeps the bar for a SyntaxError, and the tooltip on the toggle
 * only.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const fresh = () => ({
  filePath: "/tmp/m.py" as string | null,
  source: "",
  starImportConverted: false,
  activeComposition: "comp" as string | null,
  focusedComposition: null as string | null,
  focusPath: [] as { name: string; label: string }[],
  compositionNames: ["comp"],
  compositionDisplayNames: { comp: "comp" } as Record<string, string>,
  modelError: null as string | null,
  modelErrorLine: null as number | null,
  graphIsStale: false,
  lineMap: {} as Record<string, number>,
  diagnostics: {
    mechanismCount: 2, projectionCount: 1, compositionCount: 1,
    editableVars: ["a", "b"], readOnlyVars: [] as string[], importStyle: "pnl",
    isStandardized: true, pnlVersion: "0.20", warnings: [] as string[], notices: [] as string[],
  } as any,
});
let state = fresh();
const ui = { style: "symbol" as "symbol" | "symbol-words" };
vi.mock("@/stores/modelStore", () => ({ useModelStore: <T,>(pick: (s: typeof state) => T) => pick(state) }));
vi.mock("@/stores/loadTimingStore", () => ({ useLoadTimingStore: <T,>(pick: (s: { last: null }) => T) => pick({ last: null }) }));
vi.mock("@/stores/statusBarWarningsStore", () => ({ useStatusBarWarningsStore: <T,>(pick: (s: typeof ui) => T) => pick(ui) }));
vi.mock("@/stores/notificationStore", () => ({ useNotificationStore: () => () => {} }));
vi.mock("./SyncIndicator", () => ({ SyncIndicator: () => createElement("span", { "data-testid": "sync-indicator" }) }));

import { DiagnosticPanel, diagnosticsBarColours } from "./DiagnosticPanel";

const render = () => renderToStaticMarkup(createElement(DiagnosticPanel));
const badge = (html: string) => html.match(/data-testid="diagnostics-warning-count"[^>]*>([^<]*)</)?.[1];

beforeEach(() => {
  state = fresh();
  ui.style = "symbol";
});

describe("the status bar (#109, #605)", () => {
  it("is neutral grey for a clean model, and for informational notices only", () => {
    state.diagnostics.notices = ["function-scoped nodes can't be converted"];
    const html = render();
    expect(html).toContain('data-tone="neutral"');
    expect(html).toContain("var(--pnv-surface-muted)");
    expect(html).not.toContain("warning-tint");
  });

  it("is amber for a warning or a view-only node", () => {
    state.diagnostics.warnings = ["written for PsyNeuLink 0.18"];
    expect(render()).toContain('data-tone="attention"');
    state.diagnostics.warnings = [];
    state.diagnostics.readOnlyVars = ["x"];
    expect(render()).toContain("var(--pnv-warning-tint)");
  });

  it("has its tooltip on the toggle only, not on the whole bar (B1)", () => {
    const html = render();
    expect(html.match(/data-tip="Model diagnostics: click to unfold"/g)).toHaveLength(1);
    expect(html).toMatch(/<button[^>]*data-testid="diagnostics-toggle"[^>]*data-tip="Model diagnostics: click to unfold"/);
  });

  it("names the viewed composition and gives its counts, with singulars (B15, decision 7)", () => {
    state.diagnostics.compositionCounts = { comp: { mechanismCount: 1, projectionCount: 1, nestedCompositionCount: 0 } };
    const html = render();
    expect(html).toContain(">comp<");
    expect(html).toContain("· 1 mechanism · 1 projection<");
    state.focusedComposition = "inner";
    state.focusPath = [{ name: "comp", label: "comp" }, { name: "inner", label: "Inner" }];
    state.diagnostics.compositionCounts.inner = { mechanismCount: 2, projectionCount: 0, nestedCompositionCount: 0 };
    expect(render()).toContain(">Inner<");
    expect(render()).toContain("· 2 mechanisms · 0 projections<");
  });

  it("shows warnings as a yellow ⚠ 1 by default, and with words when chosen", () => {
    state.diagnostics.warnings = ["one"];
    let html = render();
    expect(badge(html)).toBe("⚠ 1");
    expect(html).toContain('aria-label="1 warning"');
    expect(html).toContain('data-tip="1 warning: click to see it"');
    expect(html).toContain("var(--pnv-warning-tag-border)");
    ui.style = "symbol-words";
    state.diagnostics.warnings = ["one", "two"];
    html = render();
    expect(badge(html)).toBe("⚠ 2 warnings");
    expect(html).toContain('aria-label="2 warnings"');
  });

  it("has no badge for a view-only node without warnings", () => {
    state.diagnostics.readOnlyVars = ["x"];
    expect(render()).not.toContain("diagnostics-warning-count");
  });

  it("says Didn't build, in red, and keeps the bar and watcher for a SyntaxError (B8, B13)", () => {
    state.diagnostics = null;
    state.compositionNames = [];
    state.modelError = "SyntaxError: invalid syntax";
    const html = render();
    expect(html).toContain('data-testid="diagnostics-build-failed"');
    expect(html).toContain("Didn’t build");
    expect(html).toContain("var(--pnv-danger-tint)");
    expect(html).toContain('data-testid="sync-indicator"');
    expect(html).toContain(">m.py<");
    expect(html).not.toContain("mechanism");
  });

  it("has no bar before anything has loaded", () => {
    state.diagnostics = null;
    expect(render()).toBe("");
  });

  it("colours: amber edge with amber ground, grey edge with grey ground", () => {
    expect(diagnosticsBarColours(true)).toEqual({ background: "var(--pnv-warning-tint)", borderBottom: "1px solid var(--pnv-warning-border)" });
    expect(diagnosticsBarColours(false)).toEqual({ background: "var(--pnv-surface-muted)", borderBottom: "1px solid var(--pnv-border-faint)" });
  });
});
