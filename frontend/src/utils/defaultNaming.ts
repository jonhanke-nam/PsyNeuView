/**
 * Default variable-name generation for newly-created components.
 *
 * Pattern from #181: `New_<ComponentType>_<n>` where `n` is the smallest
 * positive integer that produces a name not already in use. Names
 * generated this way are valid Python identifiers and can be passed
 * directly to the backend without further sanitization.
 *
 * The user is expected to rename via the inspector after creation;
 * this only provides a sensible default so creation doesn't block on
 * a synchronous prompt.
 */

export function generateDefaultVarName(
  componentType: string,
  existingNames: Iterable<string>,
): string {
  const taken = new Set(existingNames);
  let n = 1;
  while (taken.has(`New_${componentType}_${n}`)) {
    n += 1;
  }
  return `New_${componentType}_${n}`;
}

/**
 * The names a model's code assigns at the top level (`name = …`), read from
 * the code itself (#698). The graph's own list of names (lineMap) is behind
 * the code while a write is on its way, and holds the last good graph while
 * the code doesn't build; a new name is checked against both.
 */
export function assignedNames(source: string | null | undefined): string[] {
  if (!source) return [];
  return [...source.matchAll(/^([A-Za-z_]\w*)\s*(?::[^=\n]*)?=(?!=)/gm)].map((m) => m[1]);
}
