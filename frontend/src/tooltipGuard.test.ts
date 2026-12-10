/**
 * Every tooltip is the app's own (#662).
 *
 * The browser's tooltip (`title`) is drawn by the operating system: cut off
 * at the window's edge in the Mac app, shown only on hover, never on keyboard
 * focus, and unstyled. The app draws its own (components/common/AppTooltip),
 * for any element with a `data-tip`. This reads the frontend's source and
 * fails on an element that still uses `title` for a tooltip:
 *
 *  - a `title` attribute on an HTML or SVG element in JSX (a lowercase tag);
 *  - a `title` on a component that passes it straight to its element
 *    (FORWARDS_TITLE): `Button`, React Flow's `ControlButton` and `Handle`;
 *  - `setAttribute("title", …)` or `.title = …` on an element in code;
 *  - an SVG `<title>` element written in JSX, which the browser shows as a
 *    tooltip too.
 *
 * A component's own `title` prop that means a heading (DialogHeader, Group,
 * SettingLabel…) is not a tooltip, and is not checked. The `<title>`s in
 * PsyNeuLink's own show_graph pictures are its drawing, not the app's code,
 * and are not in the source.
 *
 * A source check, not a render, like dialogInventory.test.ts. What a browser
 * shows (no `title` left on the page, the tooltip in the window and on
 * keyboard focus) is e2e/tooltips-everywhere.spec.ts.
 */
import { readFileSync, readdirSync, statSync } from "fs";
import path from "path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = import.meta.dirname;

/** Components that put their `title` prop on their element as is. */
const FORWARDS_TITLE = new Set(["Button", "ControlButton", "Handle"]);

/**
 * Justified exceptions: where `title` stays, and why. A tag here is allowed
 * everywhere; keep the list short, and say why the app's tooltip can't do it.
 */
export const TITLE_ALLOWLIST: Record<string, string> = {
  // The list a <select> opens is drawn by the operating system, outside the
  // page: the app's tooltip can't be drawn over it, the browser's can.
  option: "a native dropdown's list is drawn by the operating system, outside the page",
};

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p));
    else if (/\.(tsx|ts)$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

interface Finding {
  where: string;
  what: string;
}

function findTitles(rel: string, text: string): Finding[] {
  const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, rel.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.TSX);
  const found: Finding[] = [];
  const at = (n: ts.Node) => `${rel}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`;
  const visit = (n: ts.Node) => {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const tag = n.tagName.getText(sf);
      if (tag === "title") found.push({ where: at(n), what: `an SVG <title> — use data-tip on the shape` });
      const domLike = /^[a-z]/.test(tag) || FORWARDS_TITLE.has(tag);
      if (domLike && !(tag in TITLE_ALLOWLIST)) {
        for (const a of n.attributes.properties) {
          if (ts.isJsxAttribute(a) && a.name.getText(sf) === "title") {
            found.push({ where: at(a), what: `<${tag} title=…> — use data-tip` });
          }
        }
      }
    }
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === "setAttribute") {
      const first = n.arguments[0];
      if (first && ts.isStringLiteralLike(first) && first.text === "title") {
        found.push({ where: at(n), what: `setAttribute("title", …) — use data-tip` });
      }
    }
    if (
      ts.isBinaryExpression(n) &&
      n.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(n.left) &&
      n.left.name.text === "title" &&
      n.left.expression.getText(sf) !== "document"
    ) {
      found.push({ where: at(n), what: `.title = … — use data-tip` });
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

describe("tooltips are the app's own (#662)", () => {
  it("no element in the source uses a browser tooltip (title)", () => {
    const found = sourceFiles(SRC).flatMap((f) => findTitles(path.relative(SRC, f), readFileSync(f, "utf8")));
    expect(found.map((f) => `${f.where}  ${f.what}`)).toEqual([]);
  });

  it("the check sees a bare title, and passes a heading prop and the allowlist", () => {
    const probe = (code: string) => findTitles("probe.tsx", code).length;
    expect(probe(`<button title="Save">S</button>`)).toBe(1);
    expect(probe(`<Button kind="small" title="Save" />`)).toBe(1);
    expect(probe(`<button data-tip="Save">S</button>`)).toBe(0);
    expect(probe(`<DialogHeader title="Settings" />`)).toBe(0);
    expect(probe(`<option title="why">a</option>`)).toBe(0);
    expect(probe(`el.setAttribute("title", "Save");`)).toBe(1);
    expect(probe(`document.title = "PsyNeuView";`)).toBe(0);
    expect(probe(`<path d="M0 0"><title>An arrow</title></path>`)).toBe(1);
  });

  it("every allowlisted exception says why", () => {
    for (const [tag, why] of Object.entries(TITLE_ALLOWLIST)) {
      expect(why.length, tag).toBeGreaterThan(20);
    }
  });
});
