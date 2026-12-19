/**
 * PsyNeuLink's value labels in the Inspector (#459: step 1 shows them, step 4
 * edits them).
 *
 * A Mechanism can name whole port values with labels, set in the model with
 * ``params={pnl.INPUT_LABELS_DICT: {...}}`` / ``pnl.OUTPUT_LABELS_DICT``.
 * The backend sends them per port as ``labelsDicts``; this shows an
 * "Input labels" and an "Output labels" section, grouped by port, one row
 * per label: ``red = [1, 0, 0]``. A node without labels shows nothing, or,
 * when it can be edited, a button to add the first one.
 *
 * Editable (an `edit` prop): each label can be renamed, given a new value or
 * removed, and each port can take a new label. A value is checked against
 * the port's shape before it is sent. Each change is one Undo step, written
 * into the model code by the backend in the form the user wrote.
 */

import { portPosition } from "@/utils/portWording";
import { useState, type KeyboardEvent } from "react";
import { Button } from "@/components/common/Button";
import { nearLabelsOn, useNearLabels } from "@/stores/nearLabelStore";
import { chooseNearLabels } from "@/utils/nearLabelSave";
import { DisclosureDetails } from "@/components/common/Disclosure";
import type { LabelsDictGroup, LabelsDicts, PortInfo } from "@/types/model";
import {
  applyLabelEdit,
  currentGroups,
  labelEditDescription,
  labelNameProblem,
  labelValueText,
  notEditableReason,
  parseLabelValue,
  type EditGroup,
  type EditLabel,
  type LabelKind,
} from "@/utils/labelEdits";

/** What the Inspector gives an editable section. */
export interface LabelsEditProps {
  /** The node's name, for the Undo entry. */
  node: string;
  inputPorts: PortInfo[];
  outputPorts: PortInfo[];
  /** Write the kind's new set; resolves to an error to show, or null on success. */
  onEdit: (kind: LabelKind, groups: EditGroup[], description: string) => Promise<string | null>;
}

/** Output labels are written for port 0 only until PsyNeuLink's per-port bug is fixed. */
export const OUTPUT_PORT_NOTE =
  "Output labels can be added on the first output port only, for now: PsyNeuLink fails on " +
  "output labels given per port unless each port has exactly two (an upstream bug).";

/** A label's value as the row shows it: ``[1, 0, 0]``, nested lists kept. */
export function formatLabelValue(value: unknown, valueText?: string): string {
  if (value === null || value === undefined) return valueText ?? "";
  if (Array.isArray(value)) return `[${value.map((v) => formatLabelValue(v)).join(", ")}]`;
  return String(value);
}

type Editing = { kind: LabelKind; port: number; from: string | null } | null;

/** The inline editor for one label: its name and value, checked as you type. */
function LabelEditor({
  kind,
  port,
  from,
  initialValue,
  others,
  shape,
  busy,
  s,
  onSave,
  onCancel,
}: {
  kind: LabelKind;
  port: number;
  from: string | null;
  initialValue: unknown;
  others: string[];
  shape: number[] | undefined;
  busy: boolean;
  s: (base: number) => number;
  onSave: (to: EditLabel) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(from ?? "");
  const [valueText, setValueText] = useState(
    initialValue === undefined ? "" : labelValueText(initialValue),
  );
  const [touched, setTouched] = useState(false);
  const nameProblem = labelNameProblem(name, others);
  const parsed = parseLabelValue(valueText, shape);
  const problem = nameProblem ?? ("error" in parsed ? parsed.error : null);
  const save = () => {
    setTouched(true);
    if (problem || !("value" in parsed)) return;
    onSave({ label: name, value: parsed.value });
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      save();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    }
  };
  const field = {
    fontSize: s(12),
    fontFamily: "var(--pnv-font-mono)",
    padding: "1px 4px",
    border: "1px solid var(--pnv-border-light)",
    borderRadius: 3,
    background: "var(--pnv-surface)",
    color: "var(--pnv-text-body)",
    minWidth: 0,
  };
  const shapeHint = shape && shape.length > 0 ? `${shape.reduce((n, d) => n * d, 1)} numbers` : "numbers";
  return (
    <div data-testid={`labels-${kind}-editor-${port}`} style={{ paddingLeft: 4, marginBottom: 4 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
        <input
          aria-label="Label name"
          data-testid={`labels-${kind}-edit-name`}
          value={name}
          autoFocus
          placeholder="name"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={onKey}
          style={{ ...field, width: "35%" }}
        />
        <span style={{ color: "var(--pnv-text-faint)", fontSize: s(12) }}>=</span>
        <input
          aria-label="Label value"
          data-testid={`labels-${kind}-edit-value`}
          value={valueText}
          placeholder={`[${shapeHint}]`}
          data-tip={`The whole port value this label stands for: ${shapeHint}, such as [1, 0, 0].`}
          onChange={(e) => setValueText(e.target.value)}
          onKeyDown={onKey}
          style={{ ...field, flex: 1 }}
        />
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 3 }}>
        <Button
          kind="small"
          data-testid={`labels-${kind}-edit-save`}
          disabled={busy || (touched && problem !== null)}
          onClick={save}
          data-tip="Write this label into the model code"
        >
          {from === null ? "Add" : "Save"}
        </Button>
        <Button kind="small" data-testid={`labels-${kind}-edit-cancel`} onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        {touched && problem && (
          <span data-testid={`labels-${kind}-edit-error`} role="alert" style={{ fontSize: s(11), color: "var(--pnv-danger)" }}>
            {problem}
          </span>
        )}
      </div>
    </div>
  );
}

function PortGroup({
  kind,
  group,
  s,
  edit,
}: {
  kind: "input" | "output";
  group: LabelsDictGroup;
  s: (base: number) => number;
  edit?: GroupEdit | null;
}) {
  const unknownPort = group.portIndex === null;
  const portId = unknownPort ? `key-${group.portKey ?? "unknown"}` : String(group.portIndex);
  const names = group.labels.map((e) => e.label);
  return (
    <div data-testid={`labels-${kind}-port-${portId}`} style={{ marginBottom: 6 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 6, marginBottom: 2 }}>
        <span style={{ fontSize: s(12), fontWeight: 600, color: "var(--pnv-text-muted)" }}>
          {unknownPort ? group.portKey : group.portName}
        </span>
        {unknownPort ? (
          <span
            style={{ fontSize: s(11), color: "var(--pnv-warning-text)" }}
            data-tip="PsyNeuLink keeps these labels but no port has this name or index, so it will refuse them as inputs."
          >
            no such port
          </span>
        ) : (
          <span
            data-testid={`labels-${kind}-port-position-${portId}`}
            style={{ fontSize: s(11), color: "var(--pnv-text-faint)" }}
            data-tip={group.fromShorthand
              ? `These labels are given to the node itself, not to one of its ports. PsyNeuLink applies them to its first ${kind} port (index 0).`
              : `Labels for the ${portPosition(group.portIndex ?? 0)} of the node's ${kind} ports (index ${group.portIndex}).`}
          >
            {portPosition(group.portIndex ?? 0)}
          </span>
        )}
      </div>
      {group.labels.map((entry) =>
        edit && edit.editing?.from === entry.label ? (
          <LabelEditor
            key={entry.label}
            kind={kind}
            port={edit.port}
            from={entry.label}
            initialValue={entry.value}
            others={names.filter((n) => n !== entry.label)}
            shape={edit.shape}
            busy={edit.busy}
            s={s}
            onSave={(to) => edit.save(entry.label, to)}
            onCancel={edit.cancel}
          />
        ) : (
          <div key={entry.label} style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <div
              data-testid={`labels-${kind}-row`}
              style={{ paddingLeft: 4, fontSize: s(12), fontFamily: "var(--pnv-font-mono)", lineHeight: 1.5, flex: 1, minWidth: 0 }}
            >
              <span style={{ color: "var(--pnv-text-body)" }}>{entry.label}</span>
              <span style={{ color: "var(--pnv-text-faint)" }}> = </span>
              <span style={{ color: "var(--pnv-text-muted)" }}>{formatLabelValue(entry.value, entry.valueText)}</span>
            </div>
            {edit && (
              <>
                <Button
                  kind="small"
                  size="icon"
                  data-testid={`labels-${kind}-edit-${entry.label}`}
                  aria-label={`Edit label ${entry.label}`}
                  data-tip="Rename this label or change its value"
                  disabled={edit.busy || edit.editing !== null}
                  onClick={() => edit.start(entry.label)}
                >
                  ✎
                </Button>
                <Button
                  kind="small"
                  size="icon"
                  className="pnv-remove-x"
                  data-testid={`labels-${kind}-remove-${entry.label}`}
                  aria-label={`Remove label ${entry.label}`}
                  data-tip="Remove this label from the model code"
                  disabled={edit.busy || edit.editing !== null}
                  onClick={() => edit.remove(entry.label)}
                >
                  ✕
                </Button>
              </>
            )}
          </div>
        ),
      )}
      {edit && edit.editing && edit.editing.from === null && (
        <LabelEditor
          kind={kind}
          port={edit.port}
          from={null}
          initialValue={undefined}
          others={names}
          shape={edit.shape}
          busy={edit.busy}
          s={s}
          onSave={(to) => edit.save(null, to)}
          onCancel={edit.cancel}
        />
      )}
      {edit && !edit.editing && (
        <Button
          kind="link"
          data-testid={`labels-${kind}-add-${edit.port}`}
          disabled={edit.busy}
          onClick={() => edit.start(null)}
          data-tip={`Add a label for a whole value of ${group.portName ?? "this port"}`}
          style={{ marginLeft: 4, fontSize: s(11) }}
        >
          + Add label
        </Button>
      )}
    </div>
  );
}

/** What a port group needs to edit its labels. */
interface GroupEdit {
  port: number;
  shape: number[] | undefined;
  busy: boolean;
  /** This port's open editor, if any (`from` null: a new label). */
  editing: { from: string | null } | null;
  start: (from: string | null) => void;
  cancel: () => void;
  save: (from: string | null, to: EditLabel) => void;
  remove: (label: string) => void;
}

function OneKind({
  kind,
  groups,
  s,
  edit,
  editing,
  busy,
  setEditing,
  commit,
  nearNode,
}: {
  kind: LabelKind;
  groups: LabelsDictGroup[];
  s: (base: number) => number;
  edit?: LabelsEditProps | null;
  editing: Editing;
  busy: boolean;
  setEditing: (e: Editing) => void;
  commit: (kind: LabelKind, port: number, from: string | null, to: EditLabel | null) => void;
  /** #541: the node's name, for its "nearest label" switch (output labels only). */
  nearNode?: string | null;
}) {
  const count = groups.reduce((n, g) => n + g.labels.length, 0);
  const ports = edit ? (kind === "input" ? edit.inputPorts : edit.outputPorts) : [];
  const blocked = edit ? notEditableReason(groups) : null;
  const canEdit = !!edit && !blocked;
  const groupEdit = (port: number): GroupEdit | null =>
    canEdit && (kind === "input" || port === 0)
      ? {
          port,
          shape: ports[port]?.shape,
          busy,
          editing: editing && editing.kind === kind && editing.port === port ? { from: editing.from } : null,
          start: (from) => setEditing({ kind, port, from }),
          cancel: () => setEditing(null),
          save: (from, to) => commit(kind, port, from, to),
          remove: (label) => commit(kind, port, label, null),
        }
      : null;
  // Ports that could take labels but have none yet: a group to add the first.
  const shown = new Set(groups.map((g) => g.portIndex));
  const emptyPorts = canEdit
    ? ports
        .map((p, i) => ({ p, i }))
        .filter(({ i }) => !shown.has(i) && (kind === "input" || i === 0))
    : [];
  return (
    <DisclosureDetails
      defaultOpen
      remember={`labels.${kind}`}
      testId={`labels-${kind}-section`}
      summaryTestId={`labels-${kind}-summary`}
      style={{ minWidth: 180 }}
      summaryStyle={{
        fontSize: s(13), fontWeight: 600, color: "var(--pnv-text-body)", cursor: "pointer",
        userSelect: "none", marginBottom: 6, borderBottom: "1px solid var(--pnv-border-faint)", paddingBottom: 3,
      }}
      summary={
        <span data-tip={`PsyNeuLink's ${kind}_labels_dict: names for whole ${kind} port values, read from the model.`}>
          {kind === "input" ? "Input labels" : "Output labels"} ({count})
        </span>
      }
    >
      {groups.map((g, i) => (
        <PortGroup
          key={`${g.portIndex ?? g.portKey}-${g.fromShorthand}-${i}`}
          kind={kind}
          group={g}
          s={s}
          edit={g.portIndex === null ? null : groupEdit(g.portIndex)}
        />
      ))}
      {emptyPorts.map(({ p, i }) => (
        <PortGroup
          key={`empty-${i}`}
          kind={kind}
          group={{ portIndex: i, portName: p.name, fromShorthand: false, labels: [] }}
          s={s}
          edit={groupEdit(i)}
        />
      ))}
      {blocked && edit && (
        <div data-testid={`labels-${kind}-not-editable`} style={{ fontSize: s(11), color: "var(--pnv-text-faint)" }}>
          {blocked}
        </div>
      )}
      {canEdit && kind === "output" && ports.length > 1 && (
        <div data-testid="labels-output-port-note" style={{ fontSize: s(11), color: "var(--pnv-text-faint)", marginTop: 2 }}>
          {OUTPUT_PORT_NOTE}
        </div>
      )}
      {kind === "output" && nearNode && count > 0 && <NearLabelSwitch node={nearNode} s={s} />}
    </DisclosureDetails>
  );
}

/** What the "nearest label" switch says it does, on hover (#541). */
export const NEAR_LABEL_TIP =
  "PsyNeuLink names a value only when it matches an output label exactly. With this on, a value " +
  "that matches none shows the nearest label as “≈ red”, in a fainter style, with its " +
  "Euclidean distance in the tooltip. That is PsyNeuView's reading, not PsyNeuLink's: an exact " +
  "match still shows as plain “red”. Off: only PsyNeuLink's own labels show. Kept with this " +
  "model's layout.";

/** #541: one node's switch for showing the nearest output label, off by default. */
function NearLabelSwitch({ node, s }: { node: string; s: (base: number) => number }) {
  const on = useNearLabels((st) => nearLabelsOn(st.on, node));
  return (
    <label
      data-testid="labels-output-near-switch-label"
      data-tip={NEAR_LABEL_TIP}
      style={{ display: "flex", alignItems: "center", gap: 4, fontSize: s(12), color: "var(--pnv-text-secondary)", cursor: "pointer", marginTop: 4 }}
    >
      <input
        type="checkbox"
        data-testid="labels-output-near-switch"
        checked={on}
        onChange={(e) => chooseNearLabels(node, e.target.checked)}
        style={{ margin: 0 }}
      />
      Show the nearest label (≈) for other values
    </label>
  );
}

export function LabelsDictsSection({
  labelsDicts,
  fontScale = 1,
  edit,
  nearNode,
}: {
  labelsDicts?: LabelsDicts | null;
  fontScale?: number;
  /** #541: the node's name, for its "nearest label" switch. */
  nearNode?: string | null;
  /** Given when the node can be edited (#459, step 4). */
  edit?: LabelsEditProps | null;
}) {
  const [editing, setEditing] = useState<Editing>(null);
  const [busy, setBusy] = useState(false);
  // A kind with no labels yet, opened with its "+ Input labels" button.
  const [opened, setOpened] = useState<LabelKind[]>([]);
  const input = labelsDicts?.input ?? [];
  const output = labelsDicts?.output ?? [];
  const s = (base: number) => Math.round(base * fontScale);
  if (!edit && input.length === 0 && output.length === 0) return null;

  const commit = async (kind: LabelKind, port: number, from: string | null, to: EditLabel | null) => {
    if (!edit) return;
    const groups = applyLabelEdit(currentGroups(labelsDicts, kind), port, from, to);
    const portName = (kind === "input" ? edit.inputPorts : edit.outputPorts)[port]?.name ?? `port ${port}`;
    setBusy(true);
    const error = await edit.onEdit(kind, groups, labelEditDescription(kind, from, to, `${edit.node} (${portName})`));
    setBusy(false);
    if (!error) setEditing(null);
  };

  const kindView = (kind: LabelKind, groups: LabelsDictGroup[]) => {
    if (groups.length > 0 || opened.includes(kind)) {
      return (
        <OneKind
          kind={kind}
          groups={groups}
          s={s}
          edit={edit}
          editing={editing}
          busy={busy}
          setEditing={setEditing}
          commit={commit}
          nearNode={nearNode}
        />
      );
    }
    if (!edit) return null;
    return (
      <Button
        kind="link"
        data-testid={`labels-${kind}-start`}
        data-tip={`Add PsyNeuLink ${kind} labels: names for whole ${kind} port values, written into the model code.`}
        onClick={() => {
          setOpened((o) => [...o, kind]);
          setEditing({ kind, port: 0, from: null });
        }}
        style={{ fontSize: s(12), display: "block", marginBottom: 4 }}
      >
        + {kind === "input" ? "Input labels" : "Output labels"}
      </Button>
    );
  };

  return (
    <>
      {kindView("input", input)}
      {kindView("output", output)}
    </>
  );
}
