/**
 * A result value's PsyNeuLink output label, shown beside the numbers (#459, step 3).
 *
 * `[1, 0, 0]  red`. Several labels that stand for the same value read
 * `red / warm`; the first is the one PsyNeuLink reads the value as. A value
 * that matches no label shows nothing here, just its numbers, unless the
 * node's "nearest label" switch is on (#541): then it shows the nearest label
 * as `≈ red`, fainter, with the distance in the tooltip. That is never shown
 * as PsyNeuLink's answer: it has its own look and its own test id
 * (`<testId>-near`).
 */
import {
  nearestLabel,
  nearLabelText,
  nearLabelTitle,
  outputLabelText,
  outputLabelTitle,
  type LabelledNode,
} from "@/utils/resultLabels";
import { portLabels } from "@/utils/pnlLabels";
import { nearLabelsOn, useNearLabels } from "@/stores/nearLabelStore";

/** Where a near label comes from: the node, its value and the output port. */
export interface NearFrom {
  node: LabelledNode | undefined;
  /** Names the node may be known by in the switch's store (log name, label, varName). */
  names?: (string | null | undefined)[];
  value: unknown;
  port: number;
}

export function OutputLabelTag({
  labels,
  testId,
  nearFrom,
}: {
  labels?: string[] | null;
  testId?: string;
  /** #541: given where the nearest label may be shown. */
  nearFrom?: NearFrom | null;
}) {
  const on = useNearLabels((s) =>
    nearFrom ? nearLabelsOn(s.on, nearFrom.node?.label, nearFrom.node?.varName, ...(nearFrom.names ?? [])) : false,
  );
  const text = outputLabelText(labels);
  if (text && labels) {
    return (
      <span
        data-testid={testId ?? "run-output-label"}
        data-tip={outputLabelTitle(labels)}
        style={{
          marginLeft: 8,
          color: "var(--pnv-text-body)",
          fontWeight: 600,
          whiteSpace: "nowrap",
        }}
      >
        {text}
      </span>
    );
  }
  if (!on || !nearFrom) return null;
  const near = nearestLabel(nearFrom.value, portLabels(nearFrom.node?.labelsDicts, "output", nearFrom.port));
  if (!near) return null;
  return <NearLabelTag text={nearLabelText(near)} tip={nearLabelTitle(near)} testId={`${testId ?? "run-output-label"}-near`} />;
}

/** The look of a near label: lighter, not bold, italic, so it never reads as PsyNeuLink's. */
export function NearLabelTag({ text, tip, testId }: { text: string; tip: string; testId: string }) {
  return (
    <span
      data-testid={testId}
      data-label-match="near"
      data-tip={tip}
      style={{
        marginLeft: 8,
        color: "var(--pnv-text-hint)",
        fontWeight: 400,
        fontStyle: "italic",
        whiteSpace: "nowrap",
      }}
    >
      {text}
    </span>
  );
}

/**
 * The PsyNeuLink input label a trial was given, shown beside the numbers it
 * stood for (#540): `[1, 0]  red`, as typed in the Run tab.
 */
export function InputLabelTag({ label, testId }: { label?: string | null; testId?: string }) {
  if (!label) return null;
  return (
    <span
      data-testid={testId ?? "run-input-label"}
      data-tip={`PsyNeuLink input label: this trial was given "${label}"`}
      style={{
        marginLeft: 8,
        color: "var(--pnv-primary-text)",
        fontWeight: 600,
        whiteSpace: "nowrap",
      }}
    >
      {label}
    </span>
  );
}
