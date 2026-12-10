/**
 * What Open ▸ New Model writes, and the name it suggests (#704).
 *
 * A new model starts blank: the standard header, `import psyneulink as pnl`
 * and one empty Composition named after the model. The Mechanisms and
 * Projections banners are there, empty, so the first component placed lands
 * under its banner. "Simple pathway" is the old two-node starter
 * (input_node → output_node), still offered, and what a walkthrough written
 * around those two nodes asks for.
 */

export type NewModelStarter = "blank" | "pathway";

export const NEW_MODEL_STARTERS: { value: NewModelStarter; label: string }[] = [
  { value: "blank", label: "Blank" },
  { value: "pathway", label: "Simple pathway (input → output)" },
];

const BANNER = "# ==============================================================";

function section(title: string, body = ""): string {
  return `${BANNER}\n# ${title}\n${BANNER}\n${body ? `\n${body}` : ""}`;
}

const PATHWAY_MECHANISMS = `input_node = pnl.TransferMechanism(
    input_shapes=[1],
    function=pnl.Linear(),
    name='input_node'
)

output_node = pnl.TransferMechanism(
    input_shapes=[1],
    function=pnl.Linear(),
    name='output_node'
)
`;

const PATHWAY_PROJECTIONS = `input_to_output = pnl.MappingProjection(
    sender=input_node,
    receiver=output_node,
    name='input_to_output'
)
`;

/** The source of a new model called `name` (already a valid Python name). */
export function newModelSource(name: string, pnlVersion: string, starter: NewModelStarter = "blank"): string {
  const pathway = starter === "pathway";
  const composition =
    `${name} = pnl.Composition(name='${name}')\n` +
    (pathway
      ? `${name}.add_node(input_node)\n${name}.add_node(output_node)\n${name}.add_projection(input_to_output)\n`
      : "");
  return [
    `# PsyNeuLink Model File\n# Format Version: 1.0\n# PsyNeuLink: ${pnlVersion}\n# Model: ${name}\n`,
    "import psyneulink as pnl\n",
    section("Mechanisms", pathway ? PATHWAY_MECHANISMS : ""),
    section("Projections", pathway ? PATHWAY_PROJECTIONS : ""),
    section("Compositions", composition),
  ].join("\n");
}

const PYTHON_KEYWORDS = new Set([
  "False", "None", "True", "and", "as", "assert", "async", "await", "break", "class", "continue",
  "def", "del", "elif", "else", "except", "finally", "for", "from", "global", "if", "import", "in",
  "is", "lambda", "nonlocal", "not", "or", "pass", "raise", "return", "try", "while", "with", "yield",
]);

/**
 * Why `name` can't be a new model's name in a folder whose model files are
 * `taken` (their names without `.py`), or null when it can: it becomes the
 * file name and the Composition's variable, so it must be a Python name.
 */
export function newModelNameProblem(name: string, taken: readonly string[]): string | null {
  const n = name.trim();
  if (!n) return "Enter a name.";
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) {
    return /^[0-9]/.test(n)
      ? "A name can't start with a digit."
      : "Use letters, digits and underscores only (a Python name).";
  }
  if (PYTHON_KEYWORDS.has(n)) return `"${n}" is a Python keyword.`;
  if (n === "pnl" || n === "psyneulink") return `"${n}" is the PsyNeuLink import's name.`;
  if (taken.includes(n)) return `${n}.py is already in this folder.`;
  return null;
}

/** `new_model_N`, the first N from 1 not used by a model file in the folder. */
export function suggestNewModelName(taken: readonly string[]): string {
  const used = new Set(taken);
  let n = 1;
  while (used.has(`new_model_${n}`)) n += 1;
  return `new_model_${n}`;
}
