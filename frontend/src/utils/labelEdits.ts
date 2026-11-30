/**
 * Editing a node's PsyNeuLink labels in the Inspector (#459, step 4).
 *
 * An edit changes one kind (input or output) and is sent as that kind's whole
 * new set, one group per port: `{portIndex, labels: [{label, value}]}`. The
 * backend writes it into the model code in the form the user already used.
 * These are the pure parts: reading the current set, applying one change,
 * and checking a label's name and value before anything is sent.
 */
import type { LabelsDictGroup, LabelsDicts } from "@/types/model";

export type LabelKind = "input" | "output";

export interface EditLabel {
  label: string;
  value: unknown;
}

export interface EditGroup {
  portIndex: number;
  labels: EditLabel[];
}

/** Why a kind's labels can't be edited here, or null when they can. */
export function notEditableReason(groups: LabelsDictGroup[]): string | null {
  if (groups.some((g) => g.portIndex === null)) {
    return "One of these keys names no port of this node, so they are edited in the code instead.";
  }
  if (groups.some((g) => g.labels.some((e) => e.value === null || e.value === undefined))) {
    return "One of these values isn't plain numbers, so they are edited in the code instead.";
  }
  return null;
}

/** The kind's current labels in the form an edit sends. Two groups for one port are merged, as PsyNeuLink does. */
export function currentGroups(labelsDicts: LabelsDicts | null | undefined, kind: LabelKind): EditGroup[] {
  const byPort = new Map<number, EditLabel[]>();
  for (const g of labelsDicts?.[kind] ?? []) {
    if (g.portIndex === null) continue;
    const labels = byPort.get(g.portIndex) ?? [];
    for (const e of g.labels) {
      if (!labels.some((l) => l.label === e.label)) labels.push({ label: e.label, value: e.value });
    }
    byPort.set(g.portIndex, labels);
  }
  return [...byPort.entries()]
    .sort(([a], [b]) => a - b)
    .map(([portIndex, labels]) => ({ portIndex, labels }));
}

/**
 * The set after one change on `port`: add (`from` null), rename and/or set the
 * value of `from` (`to` given), or delete `from` (`to` null).
 */
export function applyLabelEdit(
  groups: EditGroup[],
  port: number,
  from: string | null,
  to: EditLabel | null,
): EditGroup[] {
  const next = groups.map((g) => ({ portIndex: g.portIndex, labels: [...g.labels] }));
  let group = next.find((g) => g.portIndex === port);
  if (!group) {
    group = { portIndex: port, labels: [] };
    next.push(group);
    next.sort((a, b) => a.portIndex - b.portIndex);
  }
  const at = from === null ? -1 : group.labels.findIndex((l) => l.label === from);
  if (to === null) {
    if (at >= 0) group.labels.splice(at, 1);
  } else if (at >= 0) {
    group.labels[at] = to;
  } else {
    group.labels.push(to);
  }
  return next.filter((g) => g.labels.length > 0);
}

/** A label's name, checked: null when fine, else why not. */
export function labelNameProblem(name: string, others: string[]): string | null {
  if (!name.trim()) return "A label needs a name.";
  if (name !== name.trim()) return "A label's name can't start or end with a space.";
  if (others.includes(name)) return `This port already has a label called "${name}".`;
  return null;
}

function countNumbers(value: unknown): number {
  return Array.isArray(value) ? value.reduce((n: number, v) => n + countNumbers(v), 0) : 1;
}

function allNumbers(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0 && value.every(allNumbers);
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Read a label's value as typed: `[1, 0, 0]`, or `1, 0, 0` without the
 * brackets, or a nested list such as `[[1, 0, 0]]`. Checked against the
 * port's shape, since PsyNeuLink only finds a wrong shape when the label is
 * used.
 */
export function parseLabelValue(
  text: string,
  shape: number[] | null | undefined,
): { value: unknown[] } | { error: string } {
  const trimmed = text.trim();
  if (!trimmed) return { error: "A label needs a value." };
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed.startsWith("[") ? trimmed : `[${trimmed}]`);
  } catch {
    return { error: "Write the value as numbers, such as [1, 0, 0]." };
  }
  if (!Array.isArray(parsed) || !allNumbers(parsed)) {
    return { error: "Write the value as numbers, such as [1, 0, 0]." };
  }
  if (shape && shape.length > 0) {
    const need = shape.reduce((n, d) => n * d, 1);
    const got = countNumbers(parsed);
    if (got !== need) {
      return { error: `This port takes ${need} number${need === 1 ? "" : "s"}; this has ${got}.` };
    }
  }
  return { value: parsed };
}

/** The value as the edit field shows it: `[1, 0, 0]`. */
export function labelValueText(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(labelValueText).join(", ")}]`;
  return String(value);
}

/** The Undo entry for an edit. */
export function labelEditDescription(kind: LabelKind, from: string | null, to: EditLabel | null, node: string): string {
  if (from === null && to) return `Added ${kind} label ${to.label} on ${node}`;
  if (to === null) return `Removed ${kind} label ${from} on ${node}`;
  if (from !== to.label) return `Renamed ${kind} label ${from} → ${to.label} on ${node}`;
  return `Changed ${kind} label ${from} on ${node}`;
}
