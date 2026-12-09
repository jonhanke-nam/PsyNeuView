/**
 * Add a port to a mechanism (#656): the short dialog.
 *
 * Opened from the node menu (Add port ▸ Input port, Output port, and Control
 * signal or Gating signal on those mechanisms), with the kind chosen there,
 * and from the Inspector's + Add port, where the kind is chosen here. It takes
 * the port's name and, for an input port, an optional size, then writes the
 * port into the mechanism's code (utils/addPort.ts). When PsyNeuLink doesn't
 * build the result, nothing is changed and its reason shows here. One Undo
 * takes a made change back.
 *
 * Closes the shared ways (#1289): the × in its header, Escape, a click
 * outside, and Cancel. Add port is the primary action; Enter in the name field
 * adds it.
 */

import { useMemo, useState } from "react";

import { Button } from "@/components/common/Button";
import { DialogHeader } from "@/components/common/dialog/DialogHeader";
import { useDismiss } from "@/components/common/dialog/useDismiss";
import { useModelStore } from "@/stores/modelStore";
import {
  addPort,
  existingPorts,
  nextPortName,
  PORT_KIND_ARGS,
  PORT_KIND_LABELS,
  PORT_NAME_PATTERN,
  portKindsFor,
  portTarget,
  useAddPortDialog,
  type AddPortKind,
  type AddPortRequest,
} from "@/utils/addPort";

/** Drawn by App; renders nothing until something opens it. */
export function AddPortDialog() {
  const request = useAddPortDialog((s) => s.request);
  if (!request) return null;
  return <AddPort key={request.nodeId + (request.kind ?? "")} request={request} />;
}

function AddPort({ request }: { request: AddPortRequest }) {
  const hide = useAddPortDialog((s) => s.hide);
  // Re-read when the model changes, so the current ports are the latest.
  useModelStore((s) => s.nodes);
  const target = portTarget(request.nodeId);
  const kinds = portKindsFor(target?.type);
  const [kind, setKind] = useState<AddPortKind>(request.kind ?? "input");
  const taken = useMemo(() => (target ? existingPorts(target, kind).map((p) => p.name) : []), [target, kind]);
  const [name, setName] = useState(() => nextPortName(request.kind ?? "input", taken));
  const [nameEdited, setNameEdited] = useState(false);
  const [size, setSize] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useDismiss(true, () => {
    if (!busy) hide();
  });

  const trimmed = name.trim();
  const nameProblem = !trimmed
    ? "a name"
    : !PORT_NAME_PATTERN.test(trimmed)
      ? "a letter or underscore first, then letters, digits, _ or -"
      : taken.includes(trimmed)
        ? `${target?.label ?? "it"} already has one called ${trimmed}`
        : null;
  const sizeValue = size.trim() === "" ? null : Number(size.trim());
  const sizeProblem =
    kind === "input" && sizeValue !== null && !(Number.isInteger(sizeValue) && sizeValue >= 1 && sizeValue <= 100000)
      ? "a whole number, 1 or more"
      : null;
  const canAdd = !!target && !nameProblem && !sizeProblem && !busy;

  const onAdd = async () => {
    if (!target || !canAdd) return;
    setBusy(true);
    setError(null);
    const err = await addPort({ target, kind, name: trimmed, size: kind === "input" ? sizeValue : null });
    setBusy(false);
    if (err) setError(err);
    else hide();
  };

  const chooseKind = (k: AddPortKind) => {
    setKind(k);
    setError(null);
    // Keep a name the person typed; otherwise suggest one for the new kind.
    if (!nameEdited && target) setName(nextPortName(k, existingPorts(target, k).map((p) => p.name)));
  };

  const fieldStyle = (bad: boolean) => ({
    width: 180,
    padding: "3px 6px",
    border: `1px solid ${bad ? "var(--pnv-danger)" : "var(--pnv-border-light)"}`,
    borderRadius: 4,
  });

  return (
    <div
      data-testid="add-port-backdrop"
      style={{
        position: "fixed", inset: 0, zIndex: 9000, display: "flex",
        alignItems: "center", justifyContent: "center", background: "var(--pnv-scrim)",
      }}
      onClick={() => {
        if (!busy) hide();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-port-title"
        data-testid="add-port-dialog"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(460px, 94%)", maxHeight: "86%", display: "flex", flexDirection: "column",
          background: "var(--pnv-surface)", borderRadius: 8, boxShadow: "var(--pnv-shadow-dialog)", overflow: "hidden",
        }}
      >
        <DialogHeader
          title={request.kind ? `Add ${PORT_KIND_LABELS[request.kind].toLowerCase()}` : "Add port"}
          titleId="add-port-title"
          onClose={hide}
        >
          {target && <span style={{ fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-muted)" }}>to {target.label}</span>}
        </DialogHeader>

        <div style={{ padding: "12px 16px", overflow: "auto", display: "flex", flexDirection: "column", gap: 12, fontSize: "var(--pnv-fs-13)" }}>
          {!target && (
            <div data-testid="add-port-gone" style={{ color: "var(--pnv-text-muted)" }}>
              This node isn&apos;t a mechanism made in the code any more, so it can&apos;t take a port.
            </div>
          )}

          {target && !request.kind && (
            <fieldset style={{ border: "none", margin: 0, padding: 0 }}>
              <legend style={{ fontWeight: 600, marginBottom: 4, padding: 0 }}>Kind</legend>
              <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
                {kinds.map((k) => (
                  <label key={k} data-testid={`add-port-kind-${k}`} style={{ display: "flex", gap: 6, alignItems: "center", cursor: "pointer" }}>
                    <input type="radio" name="add-port-kind" value={k} checked={kind === k} onChange={() => chooseKind(k)} />
                    {PORT_KIND_LABELS[k]}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          {target && (
            <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span style={{ fontWeight: 600, minWidth: 40 }}>Name</span>
              <input
                data-testid="add-port-name"
                autoFocus
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setNameEdited(true);
                  setError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void onAdd();
                  }
                }}
                onFocus={(e) => e.currentTarget.select()}
                style={fieldStyle(!!nameProblem)}
              />
              {nameProblem && <span style={{ color: "var(--pnv-danger)", fontSize: "var(--pnv-fs-12)" }}>{nameProblem}</span>}
            </label>
          )}

          {target && kind === "input" && (
            <label style={{ display: "flex", gap: 8, alignItems: "center" }} data-tip="How many elements the port takes. Leave empty for 1.">
              <span style={{ fontWeight: 600, minWidth: 40 }}>Size</span>
              <input
                data-testid="add-port-size"
                value={size}
                onChange={(e) => {
                  setSize(e.target.value);
                  setError(null);
                }}
                placeholder="1"
                inputMode="numeric"
                style={{ ...fieldStyle(!!sizeProblem), width: 80 }}
              />
              {sizeProblem && <span style={{ color: "var(--pnv-danger)", fontSize: "var(--pnv-fs-12)" }}>{sizeProblem}</span>}
            </label>
          )}

          {target && (
            <div data-testid="add-port-writes" style={{ fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-muted)", lineHeight: 1.5 }}>
              Writes <code>{trimmed || "…"}</code> into <code>{PORT_KIND_ARGS[kind]}=[…]</code> in {target.varName}&apos;s
              constructor, after its current {kind === "input" ? "input ports" : kind === "output" ? "output ports" : "signals"}
              {kind === "input" ? <> (its size goes in <code>input_shapes</code>)</> : null}. PsyNeuLink checks the model
              builds; one Undo takes it out.
            </div>
          )}

          {error && (
            <div
              data-testid="add-port-error"
              style={{
                fontSize: "var(--pnv-fs-13)", lineHeight: 1.5, padding: "8px 12px", borderRadius: 6, color: "var(--pnv-text-body)",
                background: "var(--pnv-warning-tint)", border: "1px solid var(--pnv-warning-border)",
              }}
            >
              {error}
            </div>
          )}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "10px 16px", borderTop: "1px solid var(--pnv-border-faint)" }}>
          <Button kind="secondary" onClick={hide} disabled={busy} data-testid="add-port-cancel">
            Cancel
          </Button>
          <Button kind="primary" onClick={() => void onAdd()} disabled={!canAdd} data-testid="add-port-confirm">
            {busy ? "Adding…" : "Add port"}
          </Button>
        </div>
      </div>
    </div>
  );
}
