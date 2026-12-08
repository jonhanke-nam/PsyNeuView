/**
 * PsyNeuLink labels as Run and Learn inputs (#459, step 2).
 *
 * A PsyNeuLink label names a port's whole value: with
 * `params={pnl.INPUT_LABELS_DICT: {"red": [1, 0, 0]}}`, the input `"red"`
 * stands for `[1, 0, 0]`. Labels are kept per port (the backend sends them
 * as `labelsDicts`, one group per port), and a label is accepted only on its
 * own port.
 *
 * Here a port's text may be one of its labels instead of numbers. The label
 * is checked against the port (is it one of this port's labels, and does its
 * value have the port's shape?) before anything runs, so PsyNeuLink's own
 * errors, which are unhelpful for a wrong port or shape, never come up.
 *
 * What is sent: Run sends the label text itself, so PsyNeuLink does the
 * swap (`Composition.run` → `_parse_labels`), always inside the node's list
 * of trials, never as a bare string. Learn targets are sent as numbers,
 * because PsyNeuLink's `learn()` rejects a label target as "must be
 * numeric" (an upstream bug).
 */

import type { LabelsDicts } from "@/types/model";
import {
  describeShape,
  formatTensor,
  parsePortInput,
  portShape,
  type ParseResult,
  type Tensor,
} from "@/utils/tensorInput";

/** One label of a port, as the Inspector shows it: `red = [1, 0, 0]`. */
export interface PortLabel {
  label: string;
  /** The value, or null when it isn't plain numbers. */
  value: Tensor | null;
}

/** A port's text, checked: numbers, or a label with the numbers it stands for. */
export type LabeledParse =
  | { ok: true; value: Tensor; label?: string }
  // `completions`: the port's labels that begin with the text, when it may be
  // a label still being typed (#542).
  | { ok: false; error: string; completions?: string[] };

/** A trial's input for one node as sent to PsyNeuLink: numbers, or label text. */
export type TrialInput = number | string | TrialInput[];

/**
 * The labels of one port of a node: its input labels (`kind: "input"`) or
 * output labels (`"output"`), from the node's `labelsDicts`. Groups whose key
 * names no port never match, as PsyNeuLink refuses their labels when used.
 */
export function portLabels(
  labelsDicts: LabelsDicts | null | undefined,
  kind: "input" | "output",
  portIndex: number,
): PortLabel[] {
  const groups = labelsDicts?.[kind] ?? [];
  const out: PortLabel[] = [];
  for (const group of groups) {
    if (group.portIndex !== portIndex) continue;
    for (const entry of group.labels) out.push({ label: entry.label, value: entry.value as Tensor | null });
  }
  return out;
}

/** Every port's labels, in port order: `[[...port 0], [...port 1]]`. */
export function nodePortLabels(
  labelsDicts: LabelsDicts | null | undefined,
  kind: "input" | "output",
  nPorts: number,
): PortLabel[][] {
  return Array.from({ length: Math.max(1, nPorts) }, (_, p) => portLabels(labelsDicts, kind, p));
}

/** True when any port has a label. */
export function hasLabels(labels: PortLabel[][]): boolean {
  return labels.some((p) => p.length > 0);
}

/** A typed label without the quotes a saved file or a habit may add: `"red"` → `red`. */
export function unquote(text: string): string {
  const t = text.trim();
  if (t.length >= 2 && (t[0] === '"' || t[0] === "'") && t[t.length - 1] === t[0]) return t.slice(1, -1);
  return t;
}

/** Text that is a word, not numbers or brackets: what a label looks like. */
function looksLikeWord(text: string): boolean {
  const t = text.trim();
  if (t === "" || t.startsWith("[")) return false;
  return !/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t);
}

/** The labels of a port, named for a message: `red, green, blue`. */
function labelList(labels: PortLabel[]): string {
  const names = labels.map((l) => l.label);
  return names.length > 6 ? `${names.slice(0, 6).join(", ")}, …` : names.join(", ");
}

/**
 * Check a label against a port: is it one of the port's labels, and does
 * its value fit the port's shape? Returns the value in the port's shape.
 */
export function checkLabel(name: string, labels: PortLabel[], declared: number[] | undefined): LabeledParse {
  const found = labels.find((l) => l.label === name);
  if (!found) {
    if (labels.length === 0) return { ok: false, error: `"${name}" isn't a number, and this port has no labels` };
    const completions = name ? labels.filter((l) => l.label.startsWith(name)).map((l) => l.label) : [];
    return {
      ok: false,
      error: `"${name}" isn't a label of this port (${labelList(labels)})`,
      ...(completions.length > 0 ? { completions } : {}),
    };
  }
  if (found.value === null) return { ok: false, error: `"${name}" doesn't stand for numbers` };
  const fit = parsePortInput(formatTensor(found.value), declared);
  if (!fit.ok) {
    return {
      ok: false,
      error: `"${name}" stands for ${formatTensor(found.value)}, but this port needs ${describeShape(portShape(declared))}`,
    };
  }
  return { ok: true, value: fit.value, label: name };
}

/**
 * Parse one port's text: a label of the port, or numbers (`parsePortInput`).
 * An exact label wins over numbers; a word that isn't a label is flagged,
 * naming the port's labels.
 */
export function parseLabeledPortInput(
  text: string,
  declared: number[] | undefined,
  labels: PortLabel[],
): LabeledParse {
  const name = unquote(text);
  if (labels.some((l) => l.label === name)) return checkLabel(name, labels, declared);
  if (labels.length > 0 && looksLikeWord(text)) return checkLabel(name, labels, declared);
  return parsePortInput(text, declared) as ParseResult;
}

/**
 * What a port sends to PsyNeuLink: the label text when the port holds a
 * label (Run), or its numbers. `asNumbers` sends numbers for a label too,
 * for Learn targets.
 */
export function portSendValue(parsed: LabeledParse, asNumbers = false): TrialInput {
  if (!parsed.ok) return 0;
  return parsed.label !== undefined && !asNumbers ? parsed.label : parsed.value;
}

/**
 * A trial's input with each port's label swapped for its numbers: what the
 * trial stands for, for showing results beside the inputs that made them.
 * `value` is one port's input for a one-port node, or one per port.
 */
export function resolveTrialLabels(value: TrialInput, labels: PortLabel[][]): Tensor {
  const one = (v: TrialInput, p: number): Tensor => {
    if (typeof v === "string") {
      const found = (labels[p] ?? []).find((l) => l.label === v);
      return (found?.value ?? 0) as Tensor;
    }
    return v as Tensor;
  };
  if (labels.length > 1 && Array.isArray(value)) return value.map((v, p) => one(v, p));
  return one(value, 0);
}

/** A saved trial value written back as a port's text: a label as itself, numbers in brackets. */
export function inputText(value: unknown): string {
  return typeof value === "string" ? value : formatTensor(value);
}

/** `red = [1, 0, 0]`'s right-hand side, for a parsed port holding a label. */
export function labelValueText(parsed: LabeledParse | undefined): string | null {
  if (!parsed || !parsed.ok || parsed.label === undefined) return null;
  return formatTensor(parsed.value);
}

/**
 * The labels a field's text may still become (#542): the port's labels that
 * begin with it, when the text isn't valid yet. Empty when it's valid, or
 * when no label begins with it (then it's wrong however it goes on).
 */
export function unfinishedLabel(parsed: LabeledParse | undefined): string[] {
  return parsed && !parsed.ok && parsed.completions ? parsed.completions : [];
}
