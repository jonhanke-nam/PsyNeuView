/**
 * How the code editor looks (#612): its colors, as palette tokens, the two
 * Appearance settings (Code colors, Wrapped lines), the Find panel (⌘F) and
 * the text area's spoken name.
 *
 * Colors. CodeMirror's own light style used to color the code
 * (`theme="light"` and its defaultHighlightStyle). The same rules are here,
 * each naming a `--pnv-code-*` token from styles/palette.css whose Classic
 * value is the color CodeMirror gave it, so the default look is unchanged
 * (editorLook.test.ts compares the two rule by rule). Docstrings get their
 * own mark (a string that is a statement on its own, `docstringRanges`) and
 * token, the string red in Classic; Calm makes comments grey and docstrings
 * green and italic. (A mark, not a highlight tag: a second styleTags rule
 * for "ExpressionStatement/String" loses to Python's own "String" rule in
 * @lezer/highlight 1.2, so the tag never reached a docstring.)
 *
 * Wrapped lines. "left" is CodeMirror's line wrapping, as before. "indent"
 * wraps with a hanging indent of four characters: each line is padded by
 * 4ch and its first row pulled back by the same (text-indent), so the parts
 * after the first sit indented under it. The line bands (a selected node, an
 * error, a step) set their own padding inline, so they add `--code-hang`
 * to it. "none" doesn't wrap: a long line scrolls sideways.
 */

import { HighlightStyle, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import { python } from "@codemirror/lang-python";
import { EditorState, RangeSetBuilder, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { searchPanelOpen } from "@codemirror/search";
import { tags as t, type Tag } from "@lezer/highlight";
import type { Tree } from "@lezer/common";
import type { CodeColors, WrappedLines } from "@/stores/codeEditorLookStore";

/** One highlight rule: the tags it covers, the token its color comes from, and any other style. */
export interface CodeColorRule {
  tag: Tag | Tag[];
  token?: string;
  style?: Record<string, string>;
}

/**
 * Classic: CodeMirror's defaultHighlightStyle, rule for rule, with each color
 * a token.
 */
export const CLASSIC_RULES: CodeColorRule[] = [
  { tag: t.meta, token: "--pnv-code-meta" },
  { tag: t.link, style: { textDecoration: "underline" } },
  { tag: t.heading, style: { textDecoration: "underline", fontWeight: "bold" } },
  { tag: t.emphasis, style: { fontStyle: "italic" } },
  { tag: t.strong, style: { fontWeight: "bold" } },
  { tag: t.strikethrough, style: { textDecoration: "line-through" } },
  { tag: t.keyword, token: "--pnv-code-keyword" },
  { tag: [t.atom, t.bool, t.url, t.contentSeparator, t.labelName], token: "--pnv-code-atom" },
  { tag: [t.literal, t.inserted], token: "--pnv-code-number" },
  { tag: [t.string, t.deleted], token: "--pnv-code-string" },
  { tag: [t.regexp, t.escape, t.special(t.string)], token: "--pnv-code-string-special" },
  { tag: t.definition(t.variableName), token: "--pnv-code-definition" },
  { tag: t.local(t.variableName), token: "--pnv-code-local" },
  { tag: [t.typeName, t.namespace], token: "--pnv-code-type" },
  { tag: t.className, token: "--pnv-code-class" },
  { tag: [t.special(t.variableName), t.macroName], token: "--pnv-code-special-name" },
  { tag: t.definition(t.propertyName), token: "--pnv-code-property-definition" },
  { tag: t.comment, token: "--pnv-code-comment" },
  { tag: t.invalid, token: "--pnv-code-invalid" },
];

/** What Calm changes in the highlighting: comments, nothing else (docstrings are `DOCSTRING_LOOK`). */
const CALM_CHANGES = new Map<Tag, CodeColorRule>([[t.comment, { tag: t.comment, token: "--pnv-code-comment-calm" }]]);

/** How a docstring is drawn, for each choice of Code colors. */
export const DOCSTRING_LOOK: Record<CodeColors, { token: string; fontStyle?: string }> = {
  classic: { token: "--pnv-code-docstring" },
  calm: { token: "--pnv-code-docstring-calm", fontStyle: "italic" },
};

/** The rules for a choice of Code colors. */
export function codeColorRules(colors: CodeColors): CodeColorRule[] {
  if (colors === "classic") return CLASSIC_RULES;
  return CLASSIC_RULES.map((r) => (!Array.isArray(r.tag) && CALM_CHANGES.get(r.tag)) || r);
}

const highlightStyles = new Map<CodeColors, HighlightStyle>();

/** The HighlightStyle for a choice of Code colors (made once each). */
export function codeHighlightStyle(colors: CodeColors): HighlightStyle {
  let style = highlightStyles.get(colors);
  if (!style) {
    style = HighlightStyle.define(
      codeColorRules(colors).map((r) => ({
        tag: r.tag,
        ...(r.token ? { color: `var(${r.token})` } : {}),
        ...r.style,
      })),
    );
    highlightStyles.set(colors, style);
  }
  return style;
}

/**
 * Where the docstrings are in a Python syntax tree: each string that is a
 * statement on its own (the first thing in a module, class or function, or a
 * bare string used as a note), between `from` and `to`.
 */
export function docstringRanges(tree: Tree, from = 0, to = tree.length): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  tree.iterate({
    from,
    to,
    enter: (node) => {
      if (node.name === "String" && node.node.parent?.name === "ExpressionStatement") {
        out.push({ from: node.from, to: node.to });
        return false;
      }
      return undefined;
    },
  });
  return out;
}

const docstringMark = Decoration.mark({ class: "pnv-code-docstring" });

function docstringMarks(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const tree = syntaxTree(view.state);
  for (const { from, to } of view.visibleRanges) {
    for (const r of docstringRanges(tree, from, to)) builder.add(r.from, r.to, docstringMark);
  }
  return builder.finish();
}

/** Marks the docstrings in view, for `docstringTheme`. */
const docstrings = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = docstringMarks(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) {
        this.decorations = docstringMarks(u.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

/** A docstring's color, over the string red inside it. */
function docstringTheme(colors: CodeColors): Extension {
  const look = DOCSTRING_LOOK[colors];
  const style = { color: `var(${look.token})`, ...(look.fontStyle ? { fontStyle: look.fontStyle } : {}) };
  return EditorView.theme({ ".pnv-code-docstring, .pnv-code-docstring *": style });
}

const docstringThemes = new Map<CodeColors, Extension>();
function docstringThemeFor(colors: CodeColors): Extension {
  let theme = docstringThemes.get(colors);
  if (!theme) docstringThemes.set(colors, (theme = docstringTheme(colors)));
  return theme;
}

/** The hanging indent of "Indent them", in characters. */
export const HANG_CH = 4;

/** The class the content carries in each wrap mode, and whether CodeMirror wraps. */
export function wrapSpec(mode: WrappedLines): { wrap: boolean; hang: boolean } {
  return { wrap: mode !== "none", hang: mode === "indent" };
}

/** The extensions for a choice of Wrapped lines. */
export function wrapExtension(mode: WrappedLines): Extension {
  const { wrap, hang } = wrapSpec(mode);
  return [
    wrap ? EditorView.lineWrapping : [],
    hang ? EditorView.contentAttributes.of({ class: "pnv-code-hang" }) : [],
  ];
}

/**
 * The padding a line band (a selected node, an error, a step) sets inline:
 * its own 4px, plus the hanging indent when wrapped lines are indented.
 */
export const BAND_PADDING = "padding-left: calc(4px + var(--code-hang, 0px));";

/** The words of the Find panel, in the app's capitals (#612 B4). */
const SEARCH_PHRASES = {
  next: "Next",
  previous: "Previous",
  all: "All",
  "match case": "Match case",
  regexp: "Regexp",
  "by word": "By word",
  replace: "Replace",
  "replace all": "Replace all",
  close: "Close",
};

/** Every target in the Find panel is at least this tall (WCAG 2.5.8). */
const TARGET = "24px";

/**
 * The editor's look, all palette tokens: its background, the gutter, the
 * current line, the selection and cursor, Find's matches, and the Find panel
 * restyled like the app's secondary buttons and fields (#612 B4). These
 * replace the colors CodeMirror's light theme gave, with the same values.
 */
export const codeTheme: Extension = EditorView.theme({
  "&": { backgroundColor: "var(--pnv-code-editor-bg)" },
  ".cm-content": { caretColor: "var(--pnv-code-cursor)" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--pnv-code-cursor)" },
  ".cm-gutters": {
    backgroundColor: "var(--pnv-code-gutter-bg)",
    color: "var(--pnv-code-gutter-text)",
    borderColor: "var(--pnv-code-gutter-border)",
  },
  ".cm-activeLine": { backgroundColor: "var(--pnv-code-active-line)" },
  ".cm-activeLineGutter": { backgroundColor: "var(--pnv-code-active-line-gutter)" },
  ".cm-selectionBackground": { background: "var(--pnv-code-selection-unfocused)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": {
    background: "var(--pnv-code-selection)",
  },
  ".cm-searchMatch": { backgroundColor: "var(--pnv-code-search-match)" },
  ".cm-searchMatch-selected": { backgroundColor: "var(--pnv-code-search-match-current)" },

  // Indent them: a hanging indent for the wrapped parts of a line.
  ".cm-content.pnv-code-hang": { "--code-hang": `${HANG_CH}ch` },
  ".cm-content.pnv-code-hang .cm-line": {
    paddingLeft: `calc(6px + ${HANG_CH}ch)`,
    textIndent: `-${HANG_CH}ch`,
  },

  // The Find panel (⌘F).
  ".cm-panels": { backgroundColor: "var(--pnv-surface-sunken)", color: "var(--pnv-text-body)" },
  ".cm-panels-top": { borderBottom: "1px solid var(--pnv-border-faint)" },
  ".cm-panels-bottom": { borderTop: "1px solid var(--pnv-border-faint)" },
  ".cm-panel.cm-search": {
    padding: "4px 36px 4px 8px",
    fontSize: "var(--pnv-fs-12)",
    "& input, & button, & label": { margin: "2px 6px 2px 0" },
    "& label": {
      fontSize: "var(--pnv-fs-12)",
      color: "var(--pnv-text-secondary)",
      display: "inline-flex",
      alignItems: "center",
      gap: "4px",
      minHeight: TARGET,
      verticalAlign: "middle",
      cursor: "pointer",
    },
    "& input[type=checkbox]": { margin: "0", cursor: "pointer" },
    "& [name=close]": {
      top: "4px",
      right: "6px",
      width: TARGET,
      height: TARGET,
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      fontSize: "var(--pnv-fs-16)",
      lineHeight: "1",
      color: "var(--pnv-text-secondary)",
      borderRadius: "3px",
      cursor: "pointer",
    },
    "& [name=close]:hover": { backgroundColor: "var(--pnv-surface-muted)", color: "var(--pnv-text)" },
  },
  ".cm-textfield": {
    fontSize: "var(--pnv-fs-12)",
    minHeight: TARGET,
    boxSizing: "border-box",
    padding: "2px 6px",
    border: "1px solid var(--pnv-border)",
    borderRadius: "3px",
    backgroundColor: "var(--pnv-surface)",
    color: "var(--pnv-text-body)",
    verticalAlign: "middle",
  },
  ".cm-button": {
    backgroundImage: "none",
    backgroundColor: "var(--pnv-surface)",
    border: "1px solid var(--pnv-border)",
    borderRadius: "3px",
    color: "var(--pnv-text-secondary)",
    fontSize: "var(--pnv-fs-12)",
    padding: "0 10px",
    minHeight: TARGET,
    boxSizing: "border-box",
    verticalAlign: "middle",
    cursor: "pointer",
  },
  ".cm-button:hover": { backgroundColor: "var(--pnv-surface-muted)" },
  ".cm-button:active": { backgroundImage: "none", backgroundColor: "var(--pnv-surface-muted)" },
  // A read-only model offers no Replace (#612 B4). CodeMirror leaves it out
  // of a panel opened while the text is read only; this covers a panel
  // already open when the model became read only.
  "&.pnv-code-read-only .cm-search [name=replace], &.pnv-code-read-only .cm-search [name=replaceAll], &.pnv-code-read-only .cm-search br": {
    display: "none",
  },
});

/** Marks the editor read only, for the Find panel's rule above. */
const readOnlyClass = EditorView.editorAttributes.compute([EditorState.readOnly], (s): Record<string, string> =>
  s.readOnly ? { class: "pnv-code-read-only" } : {},
);

/** Gives the Find panel's × the app's tooltip once the panel opens. */
const closeTip = ViewPlugin.fromClass(
  class {
    constructor(view: EditorView) {
      this.tip(view);
    }
    update(u: { view: EditorView; state: EditorState }) {
      // The panel is put in the page by the panels' own plugin, in this same
      // update but maybe after this one: look once it has run.
      if (searchPanelOpen(u.state)) queueMicrotask(() => this.tip(u.view));
    }
    tip(view: EditorView) {
      const close = view.dom.querySelector(".cm-search [name=close]");
      if (close && !close.hasAttribute("data-tip")) close.setAttribute("data-tip", "Close Find (Escape)");
    }
  },
);

/**
 * Everything the model's code editor needs for its look, for a choice of
 * Code colors and Wrapped lines: the language, the colors, the theme, the
 * wrapping, the Find panel's words and its read-only form, and the text
 * area's spoken name (#612 B5).
 */
export function codeLook(colors: CodeColors, wrapped: WrappedLines, ariaLabel = "Model code"): Extension {
  return [
    python(),
    syntaxHighlighting(codeHighlightStyle(colors)),
    docstrings,
    docstringThemeFor(colors),
    codeTheme,
    wrapExtension(wrapped),
    EditorState.phrases.of(SEARCH_PHRASES),
    readOnlyClass,
    EditorView.contentAttributes.of({ "aria-label": ariaLabel }),
    closeTip,
  ];
}

/**
 * The same look for a side file (YAML, JSON): no Python, Classic colors
 * (it has no comments or docstrings in Python's sense), the editor's
 * wrapping as before, and its own spoken name.
 */
export function sideFileLook(ariaLabel: string): Extension {
  return [
    codeTheme,
    EditorState.phrases.of(SEARCH_PHRASES),
    readOnlyClass,
    EditorView.contentAttributes.of({ "aria-label": ariaLabel }),
    closeTip,
  ];
}
