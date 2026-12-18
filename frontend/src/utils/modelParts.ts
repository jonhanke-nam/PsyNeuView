/**
 * The model's parts for the Inspector's Components section (#865): its
 * compositions, nested ones inside their parent, every mechanism and every
 * projection, each once, by its PsyNeuLink name.
 */

export interface CompositionPart {
  /** The PsyNeuLink name, without the -N PsyNeuLink adds to a repeated name. */
  name: string;
  /** The name on the graph (the node id), which may carry the -N. */
  graphName: string;
  varName: string | null;
  type: string;
  children: CompositionPart[];
}

export interface MechanismPart {
  name: string;
  graphName: string;
  varName: string | null;
  type: string;
}

export interface ProjectionPart {
  /** The projection's name, which is its edge's id on the graph. */
  name: string;
  from: string;
  to: string;
  type: string;
}

export interface ModelParts {
  compositions: CompositionPart[];
  mechanisms: MechanismPart[];
  projections: ProjectionPart[];
}

export const NO_PARTS: ModelParts = { compositions: [], mechanisms: [], projections: [] };

const clean = (s: string) => s.replace(/-\d+$/, "");

/* The backend's compositions: loose JSON, read defensively. */
type Raw = Record<string, any>;

/**
 * Every module-level composition comes back as its own entry, and a nested one
 * also as a node of its parent (or, in the nested view, by name in
 * childCompositions). The tree starts at those no other composition holds.
 */
export function modelParts(compositions: Raw[] | null | undefined): ModelParts {
  const all = (compositions ?? []).filter((c) => c && c.kind === "composition");
  if (all.length === 0) return NO_PARTS;
  const byName = new Map<string, Raw>();
  for (const c of all) {
    if (c.name) byName.set(c.name, c);
    if (c.varName) byName.set(c.varName, c);
  }
  const childNames = (c: Raw): string[] => {
    const inNodes = (c.nodes ?? []).filter((n: Raw) => n?.kind === "composition").map((n: Raw) => n.name as string);
    return [...new Set([...inNodes, ...((c.childCompositions ?? []) as string[])])];
  };
  const nested = new Set<string>();
  const walkNested = (c: Raw) => {
    for (const n of c.nodes ?? []) {
      if (n?.kind === "composition") {
        nested.add(n.name);
        walkNested(n);
      }
    }
    for (const n of c.childCompositions ?? []) nested.add(n);
  };
  all.forEach(walkNested);

  const mechanisms: MechanismPart[] = [];
  const projections: ProjectionPart[] = [];
  const seenComps = new Set<string>();
  const seenMechs = new Set<string>();
  const seenProjs = new Set<string>();

  const build = (c: Raw): CompositionPart | null => {
    const key = c.name || c.varName;
    if (!key || seenComps.has(key)) return null;
    seenComps.add(key);
    for (const n of c.nodes ?? []) {
      if (n?.kind === "mechanism" && n.name && !seenMechs.has(n.name)) {
        seenMechs.add(n.name);
        mechanisms.push({ name: clean(n.name), graphName: n.name, varName: n.varName ?? null, type: n.type ?? "Mechanism" });
      }
    }
    for (const p of c.projections ?? []) {
      if (!p?.name || seenProjs.has(p.name)) continue;
      seenProjs.add(p.name);
      projections.push({
        name: p.name,
        from: clean(p.sender?.mechanism ?? "?"),
        to: clean(p.receiver?.mechanism ?? "?"),
        type: p.type ?? "Projection",
      });
    }
    const children = childNames(c)
      .map((name) => {
        const inline = (c.nodes ?? []).find((n: Raw) => n?.kind === "composition" && n.name === name);
        const full = inline && (inline.nodes || inline.projections) ? inline : byName.get(name) ?? inline;
        return full ? build(full) : null;
      })
      .filter((x): x is CompositionPart => !!x);
    return {
      name: clean(c.name || c.varName),
      graphName: c.name || c.varName,
      varName: c.varName ?? null,
      type: c.compositionType ?? "Composition",
      children,
    };
  };

  const roots = all.filter((c) => !nested.has(c.name) && !nested.has(c.varName));
  const tree = (roots.length ? roots : all).map(build).filter((x): x is CompositionPart => !!x);
  // A composition only reachable some other way still counts.
  for (const c of all) {
    const part = build(c);
    if (part) tree.push(part);
  }
  return { compositions: tree, mechanisms, projections };
}

/** How many compositions, nested ones included. */
export function compositionCount(parts: ModelParts): number {
  const count = (list: CompositionPart[]): number => list.reduce((n, c) => n + 1 + count(c.children), 0);
  return count(parts.compositions);
}
