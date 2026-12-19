/**
 * The one text-size control, for every panel that sizes its own text. (#897)
 *
 *   [ − A + ]
 *
 * One joined box: a true minus, the letter A, a plus. − and + step the
 * panel's text by 10% between 80% and 150%, and grey out at those ends; the
 * A goes back to 100%. Its tooltip gives the current size, and while the
 * size isn't 100% the A is bold, so a panel that was changed is noticeable.
 * The − and + match the graph's zoom buttons; the A says it's about text.
 *
 * Tooltips and screen-reader labels name the panel ("Smaller editor text",
 * "Larger Inspector text"). Settings ▸ Text size, for the whole app, is
 * separate; a panel's own scale multiplies it.
 *
 * docs/ui-style-conventions.md: a panel with its own text size uses this,
 * never a pair of its own (an A-minus and an A-plus).
 */

import type { CSSProperties } from "react";
import { TEXT_SCALE_MAX, TEXT_SCALE_MIN, atTextScaleMax, atTextScaleMin } from "@/utils/textScaleSteps";

export interface TextSizeControlProps {
  /** The panel, as it reads mid-sentence: "editor", "Inspector". */
  panel: string;
  /** The panel's own scale, 1 = 100%. */
  scale: number;
  onSmaller: () => void;
  onLarger: () => void;
  /** Back to 100%. */
  onReset: () => void;
  /** Test id of the box; its buttons get `-smaller`, `-reset` and `-larger`. */
  testId: string;
  /**
   * The glyphs' font size and line height, so the box is as tall as the
   * buttons beside it: the editor header's 12px at line-height 1, the
   * Inspector's small Buttons' 11px (times its zoom) at normal.
   */
  fontSize?: CSSProperties["fontSize"];
  lineHeight?: CSSProperties["lineHeight"];
}

/** The tooltips and labels, by panel and scale. */
export function textSizeLabels(panel: string, scale: number) {
  const pct = Math.round(scale * 100);
  const Panel = panel.charAt(0).toUpperCase() + panel.slice(1);
  return {
    smaller: `Smaller ${panel} text`,
    larger: `Larger ${panel} text`,
    reset: pct === 100 ? `${Panel} text: 100% (normal size)` : `${Panel} text: ${pct}%. Click for normal size`,
  };
}

export function TextSizeControl({
  panel,
  scale,
  onSmaller,
  onLarger,
  onReset,
  testId,
  fontSize = "var(--pnv-fs-12)",
  lineHeight = 1,
}: TextSizeControlProps) {
  const labels = textSizeLabels(panel, scale);
  const atMin = atTextScaleMin(scale);
  const atMax = atTextScaleMax(scale);
  const changed = Math.round(scale * 100) !== 100;
  const btn = (disabled: boolean): CSSProperties => ({
    fontSize,
    lineHeight,
    padding: "1px 5px",
    border: "none",
    background: "var(--pnv-surface-sunken)",
    cursor: disabled ? "default" : "pointer",
    color: disabled ? "var(--pnv-text-faint)" : "var(--pnv-text-secondary)",
    opacity: disabled ? 0.5 : 1,
  });
  return (
    <span
      data-testid={testId}
      data-scale={Math.round(scale * 100)}
      data-min={Math.round(TEXT_SCALE_MIN * 100)}
      data-max={Math.round(TEXT_SCALE_MAX * 100)}
      style={{
        display: "inline-flex",
        alignItems: "center",
        border: "1px solid var(--pnv-border)",
        borderRadius: 3,
        overflow: "hidden",
        flexShrink: 0,
      }}
    >
      <button
        type="button"
        data-testid={`${testId}-smaller`}
        onClick={onSmaller}
        disabled={atMin}
        style={btn(atMin)}
        data-tip={labels.smaller}
        aria-label={labels.smaller}
      >
        −
      </button>
      <button
        type="button"
        data-testid={`${testId}-reset`}
        onClick={onReset}
        style={{ ...btn(false), padding: "1px 1px", fontWeight: changed ? 700 : 400, cursor: changed ? "pointer" : "default" }}
        data-tip={labels.reset}
        aria-label={labels.reset}
      >
        A
      </button>
      <button
        type="button"
        data-testid={`${testId}-larger`}
        onClick={onLarger}
        disabled={atMax}
        style={btn(atMax)}
        data-tip={labels.larger}
        aria-label={labels.larger}
      >
        +
      </button>
    </span>
  );
}
