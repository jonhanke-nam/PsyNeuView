/**
 * How the code editor draws the model's code: Settings ▸ Appearance ▸ Code
 * editor (#612).
 *
 *  - Code colors: Classic (default), the colors the editor has always had,
 *    or Calm: grey comments and green, italic docstrings, so a model's
 *    description doesn't read as an error in red.
 *  - Wrapped lines: a line too long for the pane goes on below, starting at
 *    the left edge (default, as before), or indented under its start (a
 *    hanging indent), or doesn't wrap and scrolls sideways.
 *
 * Both are remembered per browser, like the other Appearance settings
 * (viewOnlyTagsStore); inside the Mac app the app keeps `psyneuview.` keys
 * across launches. Storage can be blocked, so every access is wrapped and the
 * default stands in. components/editor/editorLook.ts turns them into the
 * editor's extensions.
 */

import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";

export type CodeColors = "classic" | "calm";
export type WrappedLines = "left" | "indent" | "none";

export const CODE_COLORS_KEY = "psyneuview.editor.codeColors";
export const WRAPPED_LINES_KEY = "psyneuview.editor.wrappedLines";
export const DEFAULT_CODE_COLORS: CodeColors = "classic";
export const DEFAULT_WRAPPED_LINES: WrappedLines = "left";

export const CODE_COLOR_CHOICES: { id: CodeColors; label: string }[] = [
  { id: "classic", label: "Classic" },
  { id: "calm", label: "Calm: gray comments, green docstrings" },
];

export const WRAPPED_LINE_CHOICES: { id: WrappedLines; label: string }[] = [
  { id: "left", label: "Start at the left edge" },
  { id: "indent", label: "Indent them" },
  { id: "none", label: "Don't wrap (scroll sideways)" },
];

export function isCodeColors(v: unknown): v is CodeColors {
  return v === "classic" || v === "calm";
}

export function isWrappedLines(v: unknown): v is WrappedLines {
  return v === "left" || v === "indent" || v === "none";
}

function load<T>(key: string, is: (v: unknown) => v is T, fallback: T): T {
  try {
    const stored = localStorage.getItem(key);
    return is(stored) ? stored : fallback;
  } catch {
    return fallback;
  }
}

function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the choice holds for this page.
  }
}

interface CodeEditorLookState {
  codeColors: CodeColors;
  wrappedLines: WrappedLines;
  setCodeColors: (v: CodeColors) => void;
  setWrappedLines: (v: WrappedLines) => void;
}

export const useCodeEditorLookStore = create<CodeEditorLookState>((set) => ({
  codeColors: load(CODE_COLORS_KEY, isCodeColors, DEFAULT_CODE_COLORS),
  wrappedLines: load(WRAPPED_LINES_KEY, isWrappedLines, DEFAULT_WRAPPED_LINES),
  setCodeColors: (codeColors) => {
    store(CODE_COLORS_KEY, codeColors);
    recordSettingChanged("code-colors", codeColors);
    set({ codeColors });
  },
  setWrappedLines: (wrappedLines) => {
    store(WRAPPED_LINES_KEY, wrappedLines);
    recordSettingChanged("code-wrapped-lines", wrappedLines);
    set({ wrappedLines });
  },
}));
