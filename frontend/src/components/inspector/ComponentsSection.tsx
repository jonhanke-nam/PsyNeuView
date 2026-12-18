/**
 * The Inspector's Components section (#865), with nothing selected: the
 * model's compositions (nested ones inside their parent), mechanisms and
 * projections, each group folding, with its count: open when it has
 * something in it, folded when it is empty, until the user folds it. A part drawn on the graph
 * is a button that selects it there. "About this file" ends it.
 */
import { useMemo, type ReactNode } from "react";
import { Button } from "@/components/common/Button";
import { DisclosureDetails } from "@/components/common/Disclosure";
import { FoldSection } from "@/components/common/FoldSection";
import { useModelStore } from "@/stores/modelStore";
import { compositionCount, type CompositionPart } from "@/utils/modelParts";
import { graphNodeFor } from "@/utils/schedule";

type Px = (n: number) => number;


/** A part's name: a button that selects it on the graph, when it is drawn there. */
function PartName({ name, graphName, varName, edge = false, children }: { name: string; graphName: string; varName: string | null; edge?: boolean; children?: ReactNode }) {
  const nodes = useModelStore((s) => s.nodes);
  const edges = useModelStore((s) => s.edges);
  const nodeId = useMemo(
    () => (edge ? undefined : (nodes.find((n) => n.id === graphName) ?? graphNodeFor(nodes, name, varName))?.id),
    [edge, nodes, graphName, name, varName],
  );
  const edgeId = useMemo(() => (edge ? edges.find((e) => e.id === graphName)?.id : undefined), [edge, edges, graphName]);
  const label = children ?? name;
  if (!nodeId && !edgeId) return <span>{label}</span>;
  return (
    <Button
      kind="link"
      data-testid="components-part"
      data-part={graphName}
      data-tip={`Select ${name} on the graph`}
      style={{ textAlign: "left" }}
      onClick={() => {
        const st = useModelStore.getState();
        if (nodeId) st.setSelectedNodeId(nodeId);
        else if (edgeId) st.setSelectedEdgeId(edgeId);
      }}
    >
      {label}
    </Button>
  );
}

/** One part to a row, lined up under the group's title past where a fold's arrow sits. */
const row = (s: Px, depth = 0) => ({
  fontSize: s(12), color: "var(--pnv-text-secondary)", padding: "1px 0", paddingLeft: 16 + depth * 14,
  lineHeight: 1.5, display: "flex", alignItems: "baseline", gap: 2,
});
const typeNote = { color: "var(--pnv-text-faint)", marginLeft: 6 };

function CompositionRow({ c, depth, s }: { c: CompositionPart; depth: number; s: Px }) {
  const name = (
    <>
      <PartName name={c.name} graphName={c.graphName} varName={c.varName} />
      <span style={typeNote}>{c.type}</span>
    </>
  );
  if (c.children.length === 0) {
    return (
      <div data-testid="components-composition" style={row(s, depth)}>
        <ArrowSpace />
        {name}
      </div>
    );
  }
  return (
    <div data-testid="components-composition">
      <DisclosureDetails
        defaultOpen
        summaryStyle={row(s, depth)}
        summary={<span>{name}</span>}
      >
        {c.children.map((child) => <CompositionRow key={child.graphName} c={child} depth={depth + 1} s={s} />)}
      </DisclosureDetails>
    </div>
  );
}

/** The arrow's width, empty: a row that does not fold lines up with those
 *  that do. Not a DisclosureArrow, which every fold check reads as one. */
function ArrowSpace() {
  return <span aria-hidden="true" className="pnv-disclosure-arrow" style={{ visibility: "hidden" }} />;
}

/** A first-level group starts open when it has something in it, folded when empty (#865). */
export const groupStartsOpen = (count: number) => count > 0;

export function ComponentsSection({ fontPx: s, about }: { fontPx: Px; about?: ReactNode }) {
  const parts = useModelStore((st) => st.modelParts);
  const comps = compositionCount(parts);
  return (
    <FoldSection section="components" title="Components" fontPx={s} testId="inspector-components" style={{ marginTop: 0 }}>
      <FoldSection section="components.compositions" level="group" defaultOpen={groupStartsOpen(comps)} title={`Compositions (${comps})`} fontPx={s} testId="components-compositions">
        {parts.compositions.map((c) => <CompositionRow key={c.graphName} c={c} depth={0} s={s} />)}
      </FoldSection>
      <FoldSection section="components.mechanisms" level="group" defaultOpen={groupStartsOpen(parts.mechanisms.length)} title={`Mechanisms (${parts.mechanisms.length})`} fontPx={s} testId="components-mechanisms">
        {parts.mechanisms.map((m) => (
          <div key={m.graphName} data-testid="components-mechanism" style={row(s)}>
            <ArrowSpace />
            <PartName name={m.name} graphName={m.graphName} varName={m.varName} />
            <span style={typeNote}>{m.type}</span>
          </div>
        ))}
      </FoldSection>
      <FoldSection section="components.projections" level="group" defaultOpen={groupStartsOpen(parts.projections.length)} title={`Projections (${parts.projections.length})`} fontPx={s} testId="components-projections">
        {parts.projections.map((p) => (
          <div key={p.name} data-testid="components-projection" style={row(s)}>
            <ArrowSpace />
            <PartName name={`${p.from} → ${p.to}`} graphName={p.name} varName={null} edge />
            <span style={typeNote}>{p.type}</span>
          </div>
        ))}
      </FoldSection>
      {about && (
        <div data-testid="components-about" style={{ fontSize: s(11), color: "var(--pnv-text-faint)", marginTop: 6 }}>
          {about}
        </div>
      )}
    </FoldSection>
  );
}

/** The file, in one line (#865): its editable variables, view-only ones, import style and format. */
export function aboutThisFile(d: {
  editableVars?: string[];
  readOnlyVars?: string[];
  importStyle?: string;
  isStandardized?: boolean;
}): ReactNode {
  const bits: ReactNode[] = [];
  const n = d.editableVars?.length ?? 0;
  if (n > 0) bits.push(`${n} editable variable${n === 1 ? "" : "s"}`);
  const ro = d.readOnlyVars?.length ?? 0;
  if (ro > 0) bits.push(<span key="ro" style={{ color: "var(--pnv-warning)" }}>{ro} view-only</span>);
  if (d.importStyle) bits.push(`import style: ${d.importStyle}`);
  if (d.isStandardized !== undefined) bits.push(d.isStandardized ? "standard format" : "Python script");
  if (bits.length === 0) return null;
  return (
    <>
      <strong>About this file:</strong>{" "}
      {bits.map((b, i) => <span key={i}>{i > 0 && ", "}{b}</span>)}
    </>
  );
}
