/**
 * The code editor's look (#612): Classic is CodeMirror's own light style,
 * color for color, from palette tokens; Calm changes only comments and
 * docstrings; docstrings are tagged as their own thing; the wrap modes.
 */
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { describe, expect, it } from "vitest";
import { defaultHighlightStyle } from "@codemirror/language";
import { highlightTree, tagHighlighter, tags as t } from "@lezer/highlight";
import { pythonLanguage } from "@codemirror/lang-python";
import { CLASSIC_RULES, DOCSTRING_LOOK, codeColorRules, docstringRanges, wrapSpec } from "./editorLook";
import {
  CODE_COLOR_CHOICES,
  DEFAULT_CODE_COLORS,
  DEFAULT_WRAPPED_LINES,
  WRAPPED_LINE_CHOICES,
  isCodeColors,
  isWrappedLines,
} from "@/stores/codeEditorLookStore";

const palette = readFileSync(fileURLToPath(new URL("../../styles/palette.css", import.meta.url)), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

/** A token's value in palette.css, as a 6-digit lower-case hex. */
function token(name: string): string {
  const m = palette.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{3,8})\\s*;`));
  if (!m) throw new Error(`${name} is not a hex colour in palette.css`);
  return hex6(m[1]);
}
function hex6(hex: string): string {
  let h = hex.replace("#", "").toLowerCase();
  if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
  return "#" + h;
}

describe("Classic code colors (#612)", () => {
  const specs = defaultHighlightStyle.specs;

  it("has CodeMirror's rules, in its order", () => {
    expect(CLASSIC_RULES.length).toBe(specs.length);
    specs.forEach((spec, i) => {
      expect(CLASSIC_RULES[i].tag, `rule ${i}`).toEqual(spec.tag);
    });
  });

  it("gives each the color CodeMirror gave it, from a palette token", () => {
    specs.forEach((spec, i) => {
      const rule = CLASSIC_RULES[i];
      const { tag: _tag, color, ...rest } = spec as { tag: unknown; color?: string } & Record<string, string>;
      if (color) {
        expect(rule.token, `rule ${i}`).toMatch(/^--pnv-code-/);
        expect(token(rule.token!), `${rule.token}`).toBe(hex6(color));
      } else {
        expect(rule.token, `rule ${i}`).toBeUndefined();
      }
      expect(rule.style ?? {}, `rule ${i}`).toEqual(rest);
    });
  });

  it("draws docstrings in the strings' red, though they have their own token", () => {
    expect(DOCSTRING_LOOK.classic).toEqual({ token: "--pnv-code-docstring" });
    expect(token("--pnv-code-docstring")).toBe(token("--pnv-code-string"));
  });

  it("keeps CodeMirror's light theme colors for the editor around the code", () => {
    expect(token("--pnv-code-editor-bg")).toBe("#ffffff");
    expect(token("--pnv-code-gutter-bg")).toBe("#f5f5f5");
    expect(token("--pnv-code-gutter-text")).toBe("#6c6c6c");
    expect(token("--pnv-code-active-line")).toBe("#cceeff44");
    expect(token("--pnv-code-active-line-gutter")).toBe("#e2f2ff");
    expect(token("--pnv-code-selection")).toBe("#d7d4f0");
  });
});

describe("Calm code colors (#612)", () => {
  it("changes comments and docstrings only", () => {
    const classic = codeColorRules("classic");
    const calm = codeColorRules("calm");
    const changed = calm.filter((r, i) => r !== classic[i]);
    expect(changed.map((r) => r.tag)).toEqual([t.comment]);
    expect(changed.map((r) => r.token)).toEqual(["--pnv-code-comment-calm"]);
    expect(DOCSTRING_LOOK.calm).toEqual({ token: "--pnv-code-docstring-calm", fontStyle: "italic" });
  });

  it("is grey for comments and green for docstrings", () => {
    expect(token("--pnv-code-comment-calm")).toBe("#6a737d");
    expect(token("--pnv-code-docstring-calm")).toBe("#3c6e47");
  });
});

describe("docstrings (#612)", () => {
  const code = [
    '"""The model."""',
    "import psyneulink as pnl",
    "def f(x):",
    '    """What f does."""',
    "    return 'a string'  # a comment",
    "name = \"also a string\"",
  ].join("\n");
  const tree = pythonLanguage.parser.parse(code);
  const marked: Record<string, string[]> = { str: [], com: [] };
  highlightTree(
    tree,
    tagHighlighter([
      { tag: t.string, class: "str" },
      { tag: t.comment, class: "com" },
    ]),
    (from, to, cls) => {
      for (const c of cls.split(" ")) marked[c]?.push(code.slice(from, to));
    },
  );

  it("finds each string that is a statement on its own", () => {
    expect(docstringRanges(tree).map((r) => code.slice(r.from, r.to))).toEqual(['"""The model."""', '"""What f does."""']);
  });

  it("finds only those in the range asked for", () => {
    const at = code.indexOf("def");
    expect(docstringRanges(tree, at, code.length).map((r) => code.slice(r.from, r.to))).toEqual(['"""What f does."""']);
  });

  it("leaves other strings strings, and comments comments", () => {
    const docs = docstringRanges(tree).map((r) => code.slice(r.from, r.to));
    expect(marked.str.filter((x) => !docs.includes(x))).toEqual(["'a string'", '"also a string"']);
    expect(marked.com).toEqual(["# a comment"]);
  });
});

describe("the settings' choices (#612)", () => {
  it("defaults to today's look: Classic, wrapped from the left edge", () => {
    expect(DEFAULT_CODE_COLORS).toBe("classic");
    expect(DEFAULT_WRAPPED_LINES).toBe("left");
    expect(CODE_COLOR_CHOICES.map((c) => c.id)).toEqual(["classic", "calm"]);
    expect(WRAPPED_LINE_CHOICES.map((c) => c.id)).toEqual(["left", "indent", "none"]);
    expect(isCodeColors("calm") && !isCodeColors("dark")).toBe(true);
    expect(isWrappedLines("none") && !isWrappedLines("off")).toBe(true);
  });

  it("wraps from the left edge, indents the wrapped parts, or doesn't wrap", () => {
    expect(wrapSpec("left")).toEqual({ wrap: true, hang: false });
    expect(wrapSpec("indent")).toEqual({ wrap: true, hang: true });
    expect(wrapSpec("none")).toEqual({ wrap: false, hang: false });
  });
});
