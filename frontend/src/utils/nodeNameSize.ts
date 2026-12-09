/**
 * Checking a node's new name and size as they are typed in the Inspector (#699).
 * The backend checks again before it writes; these say what's wrong at once.
 */

const PYTHON_KEYWORDS = new Set([
  "False", "None", "True", "and", "as", "assert", "async", "await", "break", "class", "continue",
  "def", "del", "elif", "else", "except", "finally", "for", "from", "global", "if", "import", "in",
  "is", "lambda", "nonlocal", "not", "or", "pass", "raise", "return", "try", "while", "with", "yield",
  "match", "case", "type", "_",
]);

/** The names a model's code assigns or imports at the top level. */
export function namesInCode(source: string | null | undefined): Set<string> {
  const names = new Set<string>();
  if (!source) return names;
  for (const m of source.matchAll(/^([A-Za-z_]\w*)\s*(?::[^=\n]*)?=(?!=)/gm)) names.add(m[1]);
  for (const m of source.matchAll(/^(?:from\s+\S+\s+)?import\s+(.+)$/gm)) {
    for (const part of m[1].split(",")) {
      const alias = part.trim().split(/\s+as\s+/).pop()?.split(".")[0]?.trim();
      if (alias && /^[A-Za-z_]\w*$/.test(alias)) names.add(alias);
    }
  }
  return names;
}

/**
 * Why `name` can't be the node's new name, or null.
 *
 * With `renameVariable` (a node whose variable and name are the same), the
 * name is also the Python variable: a Python name, not a keyword, not one the
 * code already uses. Either way it must differ from the other nodes' names.
 */
export function nodeNameProblem(
  name: string,
  opts: { varName: string; currentName: string; renameVariable: boolean; source?: string | null; otherNames?: string[] },
): string | null {
  const t = name.trim();
  if (!t) return "A node needs a name.";
  if (t === opts.currentName) return null;
  if (opts.renameVariable) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(t)) return "Use letters, digits and _, not starting with a digit: it's the node's Python name too.";
    if (PYTHON_KEYWORDS.has(t)) return `'${t}' is a Python keyword, so it can't name a node.`;
    if (t !== opts.varName && namesInCode(opts.source).has(t)) return `'${t}' is already used in this model's code.`;
  }
  if (opts.otherNames?.includes(t)) return `A node named '${t}' already exists.`;
  return null;
}

// A size: 3 | [3] | 3, 2 | [3, 2] | (3, 2). Whole numbers above 0.
const SIZE_PATTERN = /^[[(]?\s*[1-9]\d*(\s*,\s*[1-9]\d*)*\s*,?\s*[\])]?$/;

/** A mechanism's size as the Size field shows it: one input's size, or one per input. */
export function sizeText(inputPorts: { shape: number[] }[]): string {
  const one = (shape: number[]) => (shape.length === 1 ? String(shape[0]) : `[${shape.join(", ")}]`);
  if (inputPorts.length === 1) return one(inputPorts[0].shape ?? []);
  return `[${inputPorts.map((p) => one(p.shape ?? [])).join(", ")}]`;
}

/** Why a typed size can't be written, or null. */
export function sizeProblem(text: string): string | null {
  const t = text.trim();
  if (!t) return "Give a size, like 3.";
  if (!SIZE_PATTERN.test(t)) return "A size is a whole number above 0, like 3, or one per input, like [3, 2].";
  return null;
}
