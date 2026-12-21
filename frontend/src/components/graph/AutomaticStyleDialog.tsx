/**
 * Your own automatic styles (#914): Automatic ▾ ▸ New automatic style… and
 * Edit automatic styles….
 *
 * A style is a recipe that arranges any model. Every value starts at
 * Standard's, so only what is wanted is changed; settings that don't apply to
 * the style it is based on are greyed out, with the reason. A style is yours
 * in every model; "Save with this model" also keeps it beside the open model,
 * so people it is shared with see the same arrangement. Saving shows the open
 * model in the style.
 *
 * Closes the shared ways (#1289): the × in its header, Escape, a click
 * outside, Cancel.
 */

import { useState } from "react";
import { DialogHeader } from "@/components/common/dialog/DialogHeader";
import { useDismiss } from "@/components/common/dialog/useDismiss";
import { Button } from "@/components/common/Button";
import { DIALOG_SCRIM_BOTTOM } from "@/constants/zLayers";
import { EDGE_ROUTING_OPTIONS, type EdgeRouting, type GraphDirection } from "@/stores/graphSettingsStore";
import { useModelStore } from "@/stores/modelStore";
import {
  GAP_LIMITS,
  STANDARD_RECIPE,
  newStyleId,
  notForBase,
  styleNameProblem,
  useUserLayoutStylesStore,
  type BaseStyle,
  type UserLayoutStyle,
} from "@/stores/userLayoutStylesStore";
import { chooseUserStyle, saveStyleWithModel } from "@/utils/customLayouts";
import { useUIStore } from "@/stores/uiStore";

interface Props {
  /** The style to show first: an id of yours, or null for a new one. */
  startWith: string | null;
  onClose: () => void;
}

const fieldStyle = {
  padding: "6px 8px",
  fontSize: "var(--pnv-fs-13)",
  border: "1px solid var(--pnv-border)",
  borderRadius: 6,
  background: "var(--pnv-surface)",
  color: "var(--pnv-text)",
} as const;

const rowStyle = { display: "grid", gridTemplateColumns: "190px 1fr", gap: 10, alignItems: "center", marginBottom: 10 } as const;
const reasonStyle = { gridColumn: "2", fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-hint)", marginTop: -6 } as const;

const BASES: { id: BaseStyle; label: string; developer?: boolean }[] = [
  { id: "layered", label: "Standard" },
  { id: "radial", label: "Radial", developer: true },
  { id: "force", label: "Force", developer: true },
];

const DIRECTIONS: { id: GraphDirection; label: string }[] = [
  { id: "BT", label: "↑ Bottom-up" },
  { id: "TB", label: "↓ Top-down" },
  { id: "LR", label: "→ Left-right" },
  { id: "RL", label: "← Right-left" },
];

function draftFor(id: string | null, styles: UserLayoutStyle[]): UserLayoutStyle {
  const found = styles.find((s) => s.id === id);
  return found ? { ...found } : { id: "", name: "", ...STANDARD_RECIPE };
}

export function AutomaticStyleDialog({ startWith, onClose }: Props) {
  const styles = useUserLayoutStylesStore((s) => s.styles);
  const modelStyle = useUserLayoutStylesStore((s) => s.modelStyle);
  const filePath = useModelStore((s) => s.filePath);
  const developerMode = useUIStore((s) => s.developerMode);
  const [draft, setDraft] = useState<UserLayoutStyle>(() => draftFor(startWith, styles));
  const savedWithModel = !!draft.id && modelStyle?.filePath === filePath && modelStyle?.style.id === draft.id;
  const [withModel, setWithModel] = useState(savedWithModel);
  const [busy, setBusy] = useState(false);
  useDismiss(!busy, onClose);

  const isNew = !draft.id;
  const others = styles.filter((s) => s.id !== draft.id).map((s) => s.name);
  const nameProblem = draft.name.trim() ? styleNameProblem(draft.name, others) : null;
  const canSave = !busy && !!draft.name.trim() && !nameProblem;
  const set = <K extends keyof UserLayoutStyle>(key: K, value: UserLayoutStyle[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const why = (k: Parameters<typeof notForBase>[0]) => notForBase(k, draft.basedOn);
  const bases = BASES.filter((b) => !b.developer || developerMode || b.id === draft.basedOn);

  const save = async () => {
    if (!canSave) return;
    setBusy(true);
    const style: UserLayoutStyle = { ...draft, name: draft.name.trim(), id: draft.id || newStyleId(styles.map((s) => s.id)) };
    useUserLayoutStylesStore.getState().save(style);
    let ok = true;
    if (withModel) ok = await saveStyleWithModel(style);
    else if (savedWithModel) ok = await saveStyleWithModel(null);
    if (ok) await chooseUserStyle(style.id);
    setBusy(false);
    if (ok) onClose();
  };

  const remove = async () => {
    if (!draft.id || !window.confirm(`Delete your automatic style "${draft.name}"? Models using it go back to the default style.`)) return;
    setBusy(true);
    if (savedWithModel) await saveStyleWithModel(null);
    useUserLayoutStylesStore.getState().remove(draft.id);
    setBusy(false);
    onClose();
  };

  const gap = (key: "rowGap" | "nodeGap", label: string, testId: string) => {
    const reason = why(key);
    return (
      <>
        <div style={rowStyle}>
          <label htmlFor={testId}>{label}</label>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <input
              id={testId}
              data-testid={testId}
              type="number"
              min={GAP_LIMITS.min}
              max={GAP_LIMITS.max}
              step={10}
              value={draft[key]}
              disabled={!!reason}
              data-tip={reason ?? undefined}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (isFinite(v)) set(key, Math.min(GAP_LIMITS.max, Math.max(GAP_LIMITS.min, v)));
              }}
              style={{ ...fieldStyle, width: 90 }}
            />
            px
          </span>
        </div>
        {reason && <div style={{ ...rowStyle, marginTop: 0 }}><span style={reasonStyle}>{reason}</span></div>}
      </>
    );
  };

  const check = (key: "ioRows" | "loopRows", label: string, testId: string) => {
    const reason = why(key);
    return (
      <div style={{ ...rowStyle, gridTemplateColumns: "1fr" }}>
        <label style={{ display: "flex", gap: 8, alignItems: "flex-start", cursor: reason ? "default" : "pointer", opacity: reason ? 0.55 : 1 }} data-tip={reason ?? undefined}>
          <input type="checkbox" data-testid={testId} checked={draft[key]} disabled={!!reason} onChange={(e) => set(key, e.target.checked)} />
          <span>
            {label}
            {reason && <span style={{ display: "block", fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-hint)" }}>{reason}</span>}
          </span>
        </label>
      </div>
    );
  };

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
      onClick={() => !busy && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="automatic-style-title"
        data-testid="automatic-style-dialog"
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--pnv-surface)",
          borderRadius: 12,
          maxWidth: 520,
          width: "92%",
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          boxShadow: "var(--pnv-shadow-dialog)",
        }}
      >
        <DialogHeader title={isNew ? "New automatic style" : "Edit automatic styles"} titleId="automatic-style-title" onClose={onClose} />
        <div style={{ padding: "16px 28px 20px", fontSize: "var(--pnv-fs-13)", color: "var(--pnv-text-body)", overflowY: "auto" }}>
          <p style={{ margin: "0 0 14px" }}>
            A style arranges any model automatically, again whenever the model changes. Every value starts at
            Standard's: change only what you want.
          </p>
          {styles.length > 0 && (
            <div style={rowStyle}>
              <label htmlFor="automatic-style-which">Style</label>
              <select
                id="automatic-style-which"
                data-testid="automatic-style-which"
                value={draft.id}
                onChange={(e) => {
                  const next = draftFor(e.target.value || null, styles);
                  setDraft(next);
                  setWithModel(!!next.id && modelStyle?.filePath === filePath && modelStyle?.style.id === next.id);
                }}
                style={fieldStyle}
              >
                {styles.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
                <option value="">New style…</option>
              </select>
            </div>
          )}
          <div style={rowStyle}>
            <label htmlFor="automatic-style-name">Name</label>
            <input
              id="automatic-style-name"
              data-testid="automatic-style-name"
              value={draft.name}
              placeholder="Wide rows"
              onChange={(e) => set("name", e.target.value)}
              aria-invalid={nameProblem ? true : undefined}
              style={fieldStyle}
            />
          </div>
          {nameProblem && (
            <div style={rowStyle}>
              <span role="alert" style={{ ...reasonStyle, color: "var(--pnv-danger)" }}>{nameProblem}</span>
            </div>
          )}
          <div style={rowStyle}>
            <label htmlFor="automatic-style-based-on">Based on</label>
            <select
              id="automatic-style-based-on"
              data-testid="automatic-style-based-on"
              value={draft.basedOn}
              onChange={(e) => set("basedOn", e.target.value as BaseStyle)}
              style={fieldStyle}
            >
              {bases.map((b) => (
                <option key={b.id} value={b.id} style={b.developer ? { color: "var(--pnv-developer)" } : undefined}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>
          <div style={rowStyle}>
            <label htmlFor="automatic-style-direction">Direction</label>
            <select
              id="automatic-style-direction"
              data-testid="automatic-style-direction"
              value={draft.direction}
              disabled={!!why("direction")}
              data-tip={why("direction") ?? undefined}
              onChange={(e) => set("direction", e.target.value as GraphDirection)}
              style={fieldStyle}
            >
              {DIRECTIONS.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>
          {why("direction") && <div style={rowStyle}><span style={reasonStyle}>{why("direction")}</span></div>}
          {gap("rowGap", "Space between rows", "automatic-style-row-gap")}
          {gap("nodeGap", "Space between nodes in a row", "automatic-style-node-gap")}
          {check("ioRows", "Inputs on the bottom and outputs on top", "automatic-style-io-rows")}
          {check("loopRows", "A loop's nodes in rows of their own", "automatic-style-loop-rows")}
          <div style={rowStyle}>
            <label htmlFor="automatic-style-lines">Line style</label>
            <select
              id="automatic-style-lines"
              data-testid="automatic-style-lines"
              value={draft.lines ?? ""}
              onChange={(e) => set("lines", (e.target.value || null) as EdgeRouting | null)}
              style={fieldStyle}
            >
              <option value="">As set in Lines ▾</option>
              {EDGE_ROUTING_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", margin: "6px 0 16px", cursor: filePath ? "pointer" : "default" }}>
            <input
              type="checkbox"
              data-testid="automatic-style-with-model"
              checked={withModel}
              disabled={!filePath}
              onChange={(e) => setWithModel(e.target.checked)}
            />
            <span>
              Save with this model
              <span style={{ display: "block", fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-hint)" }}>
                Also keeps the style beside the model, so people you share it with see the same arrangement. It is
                yours in every model either way.
              </span>
            </span>
          </label>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center" }}>
            {!isNew && (
              <Button kind="danger" data-testid="automatic-style-delete" onClick={() => void remove()} disabled={busy} style={{ marginRight: "auto" }}>
                Delete…
              </Button>
            )}
            <Button kind="secondary" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button kind="primary" data-testid="automatic-style-save" onClick={() => void save()} disabled={!canSave}>
              {isNew ? "Make style" : "Save"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
