/**
 * The badges beside the toolbar's model title, folded to dots (#522).
 *
 * The model's name wins the toolbar's space. When the title would otherwise
 * be shortened, each badge after it (format, read only, PsyNeuLink source,
 * autosave) folds to a small dot in its own colours. Its words move into its
 * hover text and its accessible name, and a click does what it did before.
 * The chip around them (FilePathChip in Toolbar.tsx) decides when to fold;
 * each badge asks `useBadgesFolded()` and passes its props through `fold`.
 */

import { createContext, createElement, useContext, type CSSProperties, type ReactNode } from "react";

export const BadgeFoldContext = createContext(false);

/** True while the badges beside the model title are folded to dots. */
export function useBadgesFolded(): boolean {
  return useContext(BadgeFoldContext);
}

const VISUALLY_HIDDEN: CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  clipPath: "inset(50%)",
  whiteSpace: "nowrap",
};

/** The width of a folded badge's dot, in pixels. */
export const DOT = 10;

/**
 * A badge's text, style and hover text, folded or not. Folded, the style
 * becomes a dot filled with `dotColor`, which keeps the badge's margin, and
 * the text is not drawn but stays: in the element (visually hidden, so what
 * reads the page still finds it), in `aria-label` and at the front of the
 * hover text.
 */
export function fold(
  folded: boolean,
  text: string,
  style: CSSProperties,
  dotColor: string,
  title?: string,
): { children: ReactNode; style: CSSProperties; title?: string; "aria-label"?: string; "data-folded"?: "true" } {
  if (!folded) return { children: text, style, title };
  return {
    children: createElement("span", { style: VISUALLY_HIDDEN }, text),
    style: {
      ...style,
      display: "inline-block",
      boxSizing: "border-box",
      width: DOT,
      height: DOT,
      minWidth: DOT,
      padding: 0,
      borderRadius: "50%",
      background: dotColor,
      border: `1px solid ${dotColor}`,
      flexShrink: 0,
      position: "relative",
    },
    title: title ? `${text}: ${title}` : text,
    "aria-label": text,
    "data-folded": "true",
  };
}
