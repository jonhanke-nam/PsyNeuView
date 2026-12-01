/**
 * One standard expand / collapse control (#418).
 *
 * docs/ui-interaction-conventions.md ("Expand and collapse") is the standard:
 * a panel edge is a PanelEdgeHandle (a resize line with an arrow tab), and a row
 * or section that folds shows the same arrow turned (DisclosureArrow, or
 * DisclosureDetails for a native <details>). This reads the frontend's source
 * and fails for:
 *
 *  - a control whose click opens or closes something (it flips an open,
 *    expanded, collapsed, folded or shown state, or calls a toggleNode /
 *    toggleSection / toggleGroup / toggleFile / toggleFolder / toggleCompact)
 *    that lacks `aria-expanded`, or that is a <div> or <span> rather than a
 *    button the keyboard can reach;
 *  - a fold drawn with a glyph outside the standard set: a ternary that picks
 *    between ▶ ▼ ▸ ▾ ◀ › ⌄ for open and closed, or a ▶ turned by a rotate;
 *  - an inline transform on the arrow (Chevron or DisclosureArrow): it beats
 *    the rule in index.css that turns the arrow from its direction, so every
 *    arrow would stay ▸ whether its section is open or not (#463);
 *  - a raw <details> / <summary> outside Disclosure.tsx (it would show the
 *    browser's own marker and no aria-expanded);
 *  - a panel splitter that is not ours (the Allotment sash, which could be
 *    neither focused nor given a collapse tab).
 *
 * A source check, not a render. e2e/expand-collapse-standard.spec.ts checks
 * the same controls in a browser, with the keyboard and the mouse.
 */
import { readFileSync, readdirSync, statSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const SRC = import.meta.dirname;

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (/\.tsx$/.test(name) && !/\.test\.tsx$/.test(name)) out.push(full);
  }
  return out;
}

/** The source without comments, so a comment that names a glyph or a tag is not a hit. */
export function stripComments(source: string): string {
  return source.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

/**
 * Each JSX opening tag: its name and its attribute text. The tag runs from
 * `<Name` to the `>` that closes it at brace depth zero, outside strings, and
 * not part of a `=>`.
 */
export function openingTags(source: string): { name: string; attrs: string }[] {
  const tags: { name: string; attrs: string }[] = [];
  const re = /<([A-Za-z][\w.]*)(?=[\s>/])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    let depth = 0;
    let quote: string | null = null;
    let i = m.index + m[0].length;
    for (; i < source.length; i++) {
      const c = source[i];
      if (quote) {
        if (c === "\\") i++;
        else if (c === quote) quote = null;
        continue;
      }
      if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0 && source[i - 1] !== "=") break;
    }
    tags.push({ name: m[1], attrs: source.slice(m.index + m[0].length, i) });
  }
  return tags;
}

/** An onClick that opens or closes something. */
const TOGGLE_CLICK =
  /onClick=\{[\s\S]*?(set\w*(Open|Expanded|Collapsed|Folded|Shown)\(\s*\(?\w+\)?\s*=>\s*!\w+|toggle(Node|Section|Group|File|Folder|Compact)\()/;

/** Glyphs that some folds used before #418; none may stand for open / closed now. */
const OLD_GLYPHS = "▶▼▸▾◀›⌄";
const OLD_GLYPH_ESCAPES = ["\\u25b6", "\\u25bc", "\\u25b8", "\\u25be", "\\u25c0", "\\u203a", "\\u2304"];
const glyphAlt = [...OLD_GLYPHS].join("|") + "|" + OLD_GLYPH_ESCAPES.map((e) => e.replace(/\\/g, "\\\\")).join("|");
/** `cond ? "▾" : "▸"`, with or without trailing text in the strings. */
const GLYPH_TERNARY = new RegExp(`\\?\\s*["'\`](${glyphAlt})[^"'\`]{0,3}["'\`]\\s*:\\s*["'\`](${glyphAlt})`, "i");
/** A ▶ turned to mean "open". */
const ROTATED_GLYPH = /\?\s*["']rotate\(90deg\)["']/;

/** A transform written inline: `transform:` in a style object, or a `transform=` / `style="transform…"` attribute. */
const INLINE_TRANSFORM = /\btransform\s*[:=]|style=["'][^"']*transform/;

/** The text of `function name(...) { ... }` up to its closing brace, or null. */
export function functionBody(source: string, name: string): string | null {
  const start = source.search(new RegExp(`function\\s+${name}\\s*\\(`));
  if (start < 0) return null;
  // The body's brace: the first "{" after the parameter list closes.
  let i = source.indexOf("(", start);
  let paren = 0;
  for (; i < source.length; i++) {
    if (source[i] === "(") paren++;
    else if (source[i] === ")" && --paren === 0) break;
  }
  const open = source.indexOf("{", i);
  let depth = 0;
  for (let j = open; j < source.length; j++) {
    if (source[j] === "{") depth++;
    else if (source[j] === "}" && --depth === 0) return source.slice(open, j + 1);
  }
  return null;
}

const files = sourceFiles(SRC);
const rel = (f: string) => path.relative(SRC, f);

describe("expand / collapse controls (#418)", () => {
  it("finds the source", () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it("every control that opens or closes something is a button with aria-expanded", () => {
    const problems: string[] = [];
    for (const f of files) {
      const src = stripComments(readFileSync(f, "utf8"));
      for (const tag of openingTags(src)) {
        if (!TOGGLE_CLICK.test(tag.attrs)) continue;
        const where = `${rel(f)} <${tag.name}>`;
        if (tag.name === "div" || tag.name === "span") problems.push(`${where}: a clickable ${tag.name}; make it a <button>`);
        if (!/aria-expanded=/.test(tag.attrs)) problems.push(`${where}: no aria-expanded`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("no fold picks an old glyph for open and closed", () => {
    const problems: string[] = [];
    for (const f of files) {
      const src = stripComments(readFileSync(f, "utf8"));
      src.split("\n").forEach((line, i) => {
        if (GLYPH_TERNARY.test(line) || ROTATED_GLYPH.test(line)) problems.push(`${rel(f)}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(problems, "use DisclosureArrow (rows) or PanelEdgeHandle (panel edges)").toEqual([]);
  });

  it("the arrow sets no inline transform, so the open state turns it (#463)", () => {
    const common = path.join(SRC, "components", "common");
    const problems: string[] = [];
    // Where the arrow is drawn: the chevron and the row arrow around it.
    for (const f of [path.join(common, "PanelEdgeHandle.tsx"), path.join(common, "Disclosure.tsx")]) {
      const src = stripComments(readFileSync(f, "utf8"));
      for (const name of ["Chevron", "DisclosureArrow"]) {
        const body = functionBody(src, name);
        if (body !== null && INLINE_TRANSFORM.test(body)) problems.push(`${rel(f)} ${name}: an inline transform`);
      }
    }
    // Where it is used: nobody turns it by hand either.
    for (const f of files) {
      for (const tag of openingTags(stripComments(readFileSync(f, "utf8")))) {
        if ((tag.name === "Chevron" || tag.name === "DisclosureArrow") && INLINE_TRANSFORM.test(tag.attrs)) {
          problems.push(`${rel(f)} <${tag.name}>: an inline transform`);
        }
      }
    }
    expect(problems, "let data-direction turn the arrow (index.css .pnv-chevron)").toEqual([]);
    // Both functions are still there to check.
    const handle = stripComments(readFileSync(path.join(common, "PanelEdgeHandle.tsx"), "utf8"));
    const disclosure = stripComments(readFileSync(path.join(common, "Disclosure.tsx"), "utf8"));
    expect(functionBody(handle, "Chevron")).not.toBeNull();
    expect(functionBody(disclosure, "DisclosureArrow")).not.toBeNull();
  });

  it("native <details> only through DisclosureDetails", () => {
    const problems = files
      .filter((f) => !f.endsWith(path.join("common", "Disclosure.tsx")))
      .filter((f) => /<(details|summary)[\s>]/.test(stripComments(readFileSync(f, "utf8"))))
      .map(rel);
    expect(problems).toEqual([]);
  });

  it("the panel splitters are PanelEdgeHandles, not Allotment sashes", () => {
    const users = files.filter((f) => /from\s+["']allotment["']/.test(readFileSync(f, "utf8"))).map(rel);
    expect(users).toEqual([]);
    const app = readFileSync(path.join(SRC, "App.tsx"), "utf8");
    expect(app).toMatch(/<SplitPane[\s\S]*<SplitPane/);
  });

  // The checks above have to be able to fail.
  it("catches the patterns it is for", () => {
    const div = openingTags(`<div onClick={() => setOpen((o) => !o)} style={{ a: 1 }}>x</div>`);
    expect(div[0].name).toBe("div");
    expect(TOGGLE_CLICK.test(div[0].attrs)).toBe(true);
    const btn = openingTags(`<button onClick={() => toggleFolder(f)} aria-expanded={x}>y</button>`);
    expect(TOGGLE_CLICK.test(btn[0].attrs) && /aria-expanded=/.test(btn[0].attrs)).toBe(true);
    expect(GLYPH_TERNARY.test(`{open ? "▾" : "▸"}`)).toBe(true);
    expect(GLYPH_TERNARY.test(`{folded ? "\\u25b6" : "\\u25bc"}`)).toBe(true);
    expect(GLYPH_TERNARY.test(`{shown ? "▼ " : "▶ "} Manage`)).toBe(true);
    expect(GLYPH_TERNARY.test(`Layout {"▾"}`)).toBe(false);
    expect(ROTATED_GLYPH.test(`transform: isExpanded ? "rotate(90deg)" : "rotate(0deg)"`)).toBe(true);
    expect(stripComments(`{/* the <details> pattern */}<b/>`)).toBe("<b/>");
    // #463: the inline turn that kept every arrow at ▸.
    const old = `function Chevron({ direction }: P) {\n  return <svg style={{ display: "block", transform: \`rotate(\${ROTATION[direction]}deg)\` }} />;\n}`;
    expect(INLINE_TRANSFORM.test(functionBody(old, "Chevron")!)).toBe(true);
    expect(INLINE_TRANSFORM.test(`<svg className="pnv-chevron" data-direction={direction} />`)).toBe(false);
    expect(INLINE_TRANSFORM.test(openingTags(`<DisclosureArrow open={o} style={{ transform: "rotate(90deg)" }} />`)[0].attrs)).toBe(true);
  });
});
