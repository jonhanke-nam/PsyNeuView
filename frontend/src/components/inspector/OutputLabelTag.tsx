/**
 * A result value's PsyNeuLink output label, shown beside the numbers (#459, step 3).
 *
 * `[1, 0, 0]  red`. Several labels that stand for the same value read
 * `red / warm`; the first is the one PsyNeuLink reads the value as. A value
 * that matches no label shows nothing here, just its numbers.
 */
import { outputLabelText, outputLabelTitle } from "@/utils/resultLabels";

export function OutputLabelTag({ labels, testId }: { labels?: string[] | null; testId?: string }) {
  const text = outputLabelText(labels);
  if (!text || !labels) return null;
  return (
    <span
      data-testid={testId ?? "run-output-label"}
      title={outputLabelTitle(labels)}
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
