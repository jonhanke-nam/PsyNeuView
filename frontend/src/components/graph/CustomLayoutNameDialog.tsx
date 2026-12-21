/**
 * Naming a custom layout (#607): New custom layout… and Rename… in the graph
 * toolbar's Custom ▾.
 *
 * When a model's second custom layout is made, the user names both: the new
 * one, and the one it had until now, pre-filled "Original" (the file on disk
 * keeps its name; "Default" never appears). Either can be renamed later.
 *
 * Closes the shared ways (#1289): the × in its header, Escape, a click
 * outside, Cancel.
 */

import { useEffect, useRef, useState } from "react";
import { DialogHeader } from "@/components/common/dialog/DialogHeader";
import { useDismiss } from "@/components/common/dialog/useDismiss";
import { Button } from "@/components/common/Button";
import { DIALOG_SCRIM_BOTTOM } from "@/constants/zLayers";
import { FIRST_LAYOUT_NAME, SHOW_GRAPH_LAYOUT_NAME, layoutNameProblem } from "@/utils/customLayouts";

interface Props {
  /** "showgraph": a new layout from show_graph's arrangement (#913). */
  mode: "new" | "rename" | "showgraph";
  /** What the layout in use is called until named: "Original", or "Library layout" (#913). */
  firstDefault?: string;
  /** For Rename: the name it has now. */
  current?: string;
  /** For New: the layout in use has no name yet, so it is named too. */
  nameFirst?: boolean;
  /** The names other layouts already have. */
  taken: string[];
  onSubmit: (name: string, firstName: string | null) => Promise<boolean>;
  onCancel: () => void;
}

const inputStyle = {
  width: "100%",
  padding: "8px 12px",
  fontSize: "var(--pnv-fs-14)",
  border: "1px solid var(--pnv-border)",
  borderRadius: 6,
  boxSizing: "border-box" as const,
};

export function CustomLayoutNameDialog({ mode, current, nameFirst = false, firstDefault = FIRST_LAYOUT_NAME, taken, onSubmit, onCancel }: Props) {
  const [name, setName] = useState(mode === "rename" ? current ?? "" : mode === "showgraph" ? SHOW_GRAPH_LAYOUT_NAME : "");
  const [first, setFirst] = useState(firstDefault);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);
  useDismiss(!busy, onCancel);

  const others = mode === "rename" ? taken.filter((t) => t !== current) : taken;
  const nameProblem = name.trim() ? layoutNameProblem(name, others, nameFirst ? first : undefined) : null;
  const firstProblem = nameFirst && first.trim() !== "" ? layoutNameProblem(first, others) : nameFirst ? "Give it a name" : null;
  const unchanged = mode === "rename" && name.trim() === current;
  const canSubmit = !busy && !!name.trim() && !nameProblem && !firstProblem && !unchanged;
  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    const ok = await onSubmit(name.trim(), nameFirst ? first.trim() : null);
    setBusy(false);
    if (ok) onCancel();
  };
  const title = mode === "new" ? "New custom layout" : mode === "showgraph" ? "New custom layout from show_graph" : "Rename custom layout";

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        bottom: DIALOG_SCRIM_BOTTOM,
        background: "var(--pnv-scrim)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 10000,
      }}
      onClick={() => !busy && onCancel()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="custom-layout-name-title"
        data-testid="custom-layout-name-dialog"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Enter") void submit();
        }}
        style={{
          background: "var(--pnv-surface)",
          borderRadius: 12,
          maxWidth: 460,
          width: "90%",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          boxShadow: "var(--pnv-shadow-dialog)",
        }}
      >
        <DialogHeader title={title} titleId="custom-layout-name-title" onClose={onCancel} />
        <div style={{ padding: "16px 28px 24px", fontSize: "var(--pnv-fs-13)", color: "var(--pnv-text-body)" }}>
          {mode === "new" && (
            <p style={{ margin: "0 0 12px" }}>
              A new layout of this model's nodes, starting where they are now. Switch between your layouts in Custom ▾.
            </p>
          )}
          {mode === "showgraph" && (
            <p style={{ margin: "0 0 12px" }}>
              A new layout with every node where PsyNeuLink's show_graph places it. Move nodes in it as in any custom
              layout; switch between your layouts in Custom ▾.
            </p>
          )}
          {nameFirst && (
            <>
              <label htmlFor="custom-layout-first-name" style={{ display: "block", marginBottom: 4 }}>
                Name for the layout you have now
              </label>
              <input
                id="custom-layout-first-name"
                data-testid="custom-layout-first-name-input"
                value={first}
                onChange={(e) => setFirst(e.target.value)}
                aria-invalid={firstProblem ? true : undefined}
                style={{ ...inputStyle, marginBottom: firstProblem ? 4 : 12 }}
              />
              {firstProblem && <Problem id="custom-layout-first-name-problem" text={firstProblem} />}
            </>
          )}
          <label htmlFor="custom-layout-name" style={{ display: "block", marginBottom: 4 }}>
            {mode !== "rename" ? (nameFirst ? "Name for the new layout" : "Name") : "New name"}
          </label>
          <input
            id="custom-layout-name"
            ref={inputRef}
            data-testid="custom-layout-name-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={mode !== "rename" ? "Talk version" : undefined}
            aria-invalid={nameProblem ? true : undefined}
            style={{ ...inputStyle, marginBottom: nameProblem ? 4 : 16 }}
          />
          {nameProblem && <Problem id="custom-layout-name-problem" text={nameProblem} />}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button kind="secondary" onClick={onCancel} disabled={busy}>
              Cancel
            </Button>
            <Button kind="primary" onClick={() => void submit()} disabled={!canSubmit} data-testid="custom-layout-name-ok">
              {mode !== "rename" ? "Make layout" : "Rename"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Problem({ id, text }: { id: string; text: string }) {
  return (
    <div id={id} role="alert" style={{ fontSize: "var(--pnv-fs-12)", color: "var(--pnv-danger)", marginBottom: 12 }}>
      {text}
    </div>
  );
}
