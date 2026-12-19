/**
 * The one text-size control (#897): it steps, greys out at the ends, and the A
 * goes back to 100%. And no panel draws an "A-" / "A+" pair of its own.
 *
 * No DOM here (vitest runs in node), so the control is rendered to markup and
 * the stepping is checked through the store the panels use.
 */
import { readdirSync, readFileSync, statSync } from "fs";
import path from "path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
});

const { TextSizeControl, textSizeLabels } = await import("./TextSizeControl");
const { useUIStore } = await import("@/stores/uiStore");
const { largerTextScale, smallerTextScale, atTextScaleMax, atTextScaleMin } = await import("@/utils/textScaleSteps");

const noop = () => {};
const render = (scale: number, panel = "editor") =>
  renderToStaticMarkup(
    createElement(TextSizeControl, { panel, scale, onSmaller: noop, onLarger: noop, onReset: noop, testId: "t" }),
  );
/** The opening tag of the button with test id `t-<which>`. */
const tag = (html: string, which: string) => html.match(new RegExp(`<button[^>]*data-testid="t-${which}"[^>]*>`))![0];

describe("text size steps", () => {
  it("steps by 10% between 80% and 150%", () => {
    expect(largerTextScale(1)).toBe(1.1);
    expect(smallerTextScale(1)).toBe(0.9);
    expect(largerTextScale(1.5)).toBe(1.5);
    expect(smallerTextScale(0.8)).toBe(0.8);
    // no float drift over a full sweep
    let v = 0.8;
    for (let i = 0; i < 7; i++) v = largerTextScale(v);
    expect(v).toBe(1.5);
    expect(atTextScaleMax(v)).toBe(true);
    for (let i = 0; i < 7; i++) v = smallerTextScale(v);
    expect(v).toBe(0.8);
    expect(atTextScaleMin(v)).toBe(true);
  });
});

describe("TextSizeControl", () => {
  it("is one box of −, A, + with a true minus", () => {
    const html = render(1);
    expect(html).toContain('data-testid="t"');
    expect([...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1])).toEqual(["−", "A", "+"]);
  });

  it("names the panel in tooltips and labels", () => {
    expect(textSizeLabels("editor", 1)).toEqual({
      smaller: "Smaller editor text",
      larger: "Larger editor text",
      reset: "Editor text: 100% (normal size)",
    });
    expect(textSizeLabels("Inspector", 1.2).reset).toBe("Inspector text: 120%. Click for normal size");
    expect(tag(render(1, "Inspector"), "larger")).toContain('aria-label="Larger Inspector text"');
  });

  it("greys out − at 80% and + at 150%, and neither in between", () => {
    expect(tag(render(0.8), "smaller")).toContain("disabled");
    expect(tag(render(0.8), "larger")).not.toContain("disabled");
    expect(tag(render(1.5), "larger")).toContain("disabled");
    expect(tag(render(1.5), "smaller")).not.toContain("disabled");
    expect(tag(render(1), "smaller")).not.toContain("disabled");
    expect(tag(render(1), "larger")).not.toContain("disabled");
  });

  it("shows a changed size: the A is bold away from 100%", () => {
    expect(tag(render(1), "reset")).toContain("font-weight:400");
    expect(tag(render(1.2), "reset")).toContain("font-weight:700");
    expect(render(1.2)).toContain('data-scale="120"');
  });
});

describe("the panels' scales (uiStore)", () => {
  beforeEach(() => {
    useUIStore.getState().resetEditorFontScale();
    useUIStore.getState().resetInspectorFontScale();
  });

  it("A resets each panel to 100%, and only that panel", () => {
    const ui = useUIStore.getState();
    ui.editorZoomIn();
    ui.editorZoomIn();
    ui.zoomOut();
    expect(useUIStore.getState().editorFontScale).toBe(1.2);
    expect(useUIStore.getState().inspectorFontScale).toBe(0.9);
    useUIStore.getState().resetEditorFontScale();
    expect(useUIStore.getState().editorFontScale).toBe(1);
    expect(useUIStore.getState().inspectorFontScale).toBe(0.9);
    expect(store.get("psyneuview_ui_prefs_editorFontScale")).toBe("1");
    useUIStore.getState().resetInspectorFontScale();
    expect(useUIStore.getState().inspectorFontScale).toBe(1);
  });

  it("stops at the ends", () => {
    for (let i = 0; i < 12; i++) useUIStore.getState().zoomIn();
    expect(useUIStore.getState().inspectorFontScale).toBe(1.5);
    for (let i = 0; i < 12; i++) useUIStore.getState().zoomOut();
    expect(useUIStore.getState().inspectorFontScale).toBe(0.8);
  });
});

describe("no A- / A+ buttons (#897)", () => {
  it("leaves no 'A-' or 'A+' button text in frontend/src", () => {
    const src = path.resolve(import.meta.dirname, "../..");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = path.join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx$/.test(name)) files.push(p);
      }
    };
    walk(src);
    expect(files.length).toBeGreaterThan(50);
    // A button's text: >A-<, >A+<, >A−< (with whitespace or a newline), or the string "A-" / "A+".
    const pair = /(>\s*A\s*[-+−]\s*<)|(["'`]A[-+−]["'`])/;
    const offenders = files.filter((f) => pair.test(readFileSync(f, "utf8"))).map((f) => path.relative(src, f));
    expect(offenders, "use TextSizeControl, not an A- / A+ pair").toEqual([]);
  });
});
