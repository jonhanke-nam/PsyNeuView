/**
 * US English is the interface's default spelling (#660).
 *
 * A source check: every string the frontend could show (string literals,
 * template text and JSX text in src/, the walkthroughs' on-screen fields, and
 * Settings' names in docs/settings-inventory.yaml) is written in US English.
 * English (UK) is produced from it at run time by i18n/spelling.ts.
 *
 * Not checked, on purpose:
 *  - comments, identifiers, CSS token names (`--pnv-…`), test ids, file
 *    names: they are not interface text;
 *  - a word joined to `-`, `_` or a letter on its left (`--pnv-colour-x`,
 *    `nodeColour`) is part of a name;
 *  - a walkthrough step's `say`: it matches the recorded narration audio and
 *    is changed only with the recording (docs/design/localization.md lists
 *    the lines that still read UK).
 *
 * A string that must keep a UK spelling (a stored value, a status the backend
 * sends) goes in ALLOWED with the reason.
 */
import { readFileSync, readdirSync, statSync } from "fs";
import path from "path";
import ts from "typescript";
import yaml from "js-yaml";
import { describe, expect, it } from "vitest";
import { UK_TO_US } from "./spelling";

const SRC = path.resolve(import.meta.dirname, "..");
const INVENTORY = path.resolve(SRC, "../../docs/settings-inventory.yaml");

/** The UK forms looked for: the map's, and a few stems it doesn't list. */
const UK_WORD = new RegExp(
  `(?<![\\w-])(${[
    ...Object.keys(UK_TO_US),
    "colour[a-z]*",
    "favourite[a-z]*",
    "behaviour[a-z]*",
    "organis[a-z]*",
    "recognis[a-z]*",
    "optimis[a-z]*",
    "minimis[a-z]*",
    "maximis[a-z]*",
    "normalis[a-z]*",
    "initialis[a-z]*",
    "visualis[a-z]*",
    "customis[a-z]*",
    "summaris[a-z]*",
    "centred",
    "greyed",
    "labelled",
    "cancelled",
    "modelled",
  ].join("|")})(?!\\w)`,
  "gi",
);

/**
 * "file: word" for a string that keeps a UK spelling on purpose, with why.
 * PaletteSidebar.tsx is listed whole for now: another change is rewriting the
 * Components panel (#659), and its strings follow in phase 2.
 */
const ALLOWED: Record<string, string> = {
  "i18n/spelling.ts": "the US/UK map itself",
  "components/graph/PaletteSidebar.tsx": "Components panel strings: phase 2, after #659 lands",
  "components/common/settings/useInstallJob.ts: cancelled": "the backend's install status value",
  "stores/busyStore.ts: cancelled": "a stored wait outcome, not shown",
  "utils/waitLog.ts: cancelled": "a stored wait outcome, not shown",
  "components/inspector/LearnPanel.tsx: cancelled": "the activity log's outcome value and entry (problem reports)",
  "utils/paletteText.ts: favourites": "search finds the Favorites in either spelling (#608 decision 11)",
  "utils/paletteText.ts: favourite": "the strip shortcut's internal kind, not shown (#372)",
};

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$|\.d\.ts$/.test(name)) out.push(full);
  }
  return out;
}

function isAllowed(file: string, word: string): boolean {
  return file in ALLOWED || `${file}: ${word.toLowerCase()}` in ALLOWED;
}

/** Interface strings with a UK spelling, as "file:line  word  text". */
function ukStringsInSource(): string[] {
  const found: string[] = [];
  for (const full of sourceFiles(SRC)) {
    const file = path.relative(SRC, full).split(path.sep).join("/");
    const text = readFileSync(full, "utf8");
    if (!UK_WORD.test(text)) continue;
    UK_WORD.lastIndex = 0;
    const sf = ts.createSourceFile(full, text, ts.ScriptTarget.Latest, true, full.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (n: ts.Node) => {
      const isText =
        ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isJsxText(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n);
      const isModulePath = n.parent && (ts.isImportDeclaration(n.parent) || ts.isExportDeclaration(n.parent));
      if (isText && !isModulePath) {
        for (const m of (n as ts.LiteralLikeNode).text.matchAll(UK_WORD)) {
          if (isAllowed(file, m[1])) continue;
          const { line } = sf.getLineAndCharacterOfPosition(n.getStart());
          found.push(`${file}:${line + 1}  ${m[1]}  ${JSON.stringify((n as ts.LiteralLikeNode).text.trim().slice(0, 80))}`);
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return found;
}

/** Walkthrough fields shown on screen: everything but `say` and step ids. */
function ukStringsInWalkthroughs(): string[] {
  const found: string[] = [];
  const dir = path.join(SRC, "walkthroughs");
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".yaml"))) {
    const doc = yaml.load(readFileSync(path.join(dir, name), "utf8"));
    const walk = (v: unknown, at: string, key: string) => {
      if (key === "say" || key === "id") return;
      if (typeof v === "string") {
        for (const m of v.matchAll(UK_WORD)) found.push(`${name} ${at}  ${m[1]}`);
      } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${at}[${i}]`, key));
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, `${at}.${k}`, k);
    };
    walk(doc, "", "");
  }
  return found;
}

describe("interface text is in US English (#660)", () => {
  it("no UK spelling in a string the frontend shows", () => {
    expect(ukStringsInSource()).toEqual([]);
  });

  it("no UK spelling in a walkthrough's on-screen text (its `say` matches the recording)", () => {
    expect(ukStringsInWalkthroughs()).toEqual([]);
  });

  it("no UK spelling in a setting's name", () => {
    const doc = yaml.load(readFileSync(INVENTORY, "utf8")) as { settings: { id: string; label: string }[] };
    const uk = doc.settings.filter((s) => s.label.match(UK_WORD)).map((s) => `${s.id}: ${s.label}`);
    expect(uk).toEqual([]);
  });

  it("the guard itself sees a UK spelling, and not a name", () => {
    expect("Colour by role".match(UK_WORD)).not.toBeNull();
    expect("Save stays greyed out".match(UK_WORD)).not.toBeNull();
    expect("var(--pnv-colour-text) nodeColour colour_key".match(UK_WORD)).toBeNull();
  });

  it("every allowance still applies to something", () => {
    // A stale allowance hides the next real one; drop it when its file changes.
    const files = new Set(sourceFiles(SRC).map((f) => path.relative(SRC, f).split(path.sep).join("/")));
    for (const key of Object.keys(ALLOWED)) {
      const file = key.split(": ")[0];
      expect(files.has(file), key).toBe(true);
      const word = key.split(": ")[1];
      if (word) expect(readFileSync(path.join(SRC, file), "utf8").toLowerCase()).toContain(word);
    }
  });
});
