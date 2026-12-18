/**
 * The Inspector's trial sets for an input node (#673): which sets in the code
 * give the selected node values, how many trials each, and a link that opens
 * the set in its tab (Run, or Learn for a training set).
 *
 * Shown for a node that takes inputs (the INPUT role) or that a set names
 * (a Learn set's target); a model with no sets says where they come from.
 */

import type { CSSProperties } from "react";
import { Button } from "@/components/common/Button";
import { useModelStore } from "@/stores/modelStore";
import { setsForNode, useTrialSetRequest } from "@/utils/trialSets";

export function TrialSetsCard({ label, roles, sFn }: { label: string; roles: string[]; sFn: (n: number) => number }) {
  const inputSets = useModelStore((s) => s.inputSets);
  const found = setsForNode(inputSets, label);
  if (!roles.includes("INPUT") && found.length === 0) return null;
  const box: CSSProperties = {
    marginBottom: 12,
    padding: "6px 10px",
    background: "var(--pnv-surface-muted)",
    border: "1px solid var(--pnv-border-faint)",
    borderRadius: 4,
    fontSize: sFn(11),
    color: "var(--pnv-text-body)",
  };
  return (
    <div data-testid="inspector-trial-sets" style={box}>
      <div style={{ fontSize: sFn(10), color: "var(--pnv-text-muted)", marginBottom: 4, letterSpacing: 0.3 }}>
        TRIAL SETS
      </div>
      {found.length === 0 ? (
        <div style={{ color: "var(--pnv-text-faint)" }}>
          No trial set in the code gives this node values. Save one from the Set ▾ menu under Inputs, in the Execution tab.
        </div>
      ) : (
        <ul style={{ margin: 0, paddingLeft: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 3 }}>
          {found.map(({ set, trials, as }) => (
            <li key={set.name} style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
              <code style={{ fontFamily: "var(--pnv-font-mono)" }}>{set.name}</code>
              <span style={{ color: "var(--pnv-text-secondary)" }}>
                {trials} trial{trials === 1 ? "" : "s"}
                {as === "target" ? ", as targets" : ""}
              </span>
              <Button
                kind="link"
                data-testid={`inspector-open-set-${set.name}`}
                onClick={() => useTrialSetRequest.getState().open(set.kind, set.name)}
                data-tip={`Choose ${set.name} in the Execution tab, ${set.kind === "learn" ? "under Learning" : "under Inputs"}`}
                style={{ marginLeft: "auto", fontSize: sFn(11) }}
              >
                Open in the Execution tab
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
