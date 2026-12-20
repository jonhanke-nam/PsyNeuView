/**
 * The marks for developer things. (#1291, #856)
 *
 * Developer mode shows extra things — catalogs under development in the Open
 * menu, the Developer / Tests entry, developer settings — and some developer
 * settings add things of their own (the show_graph tab). Nothing used to say
 * they were there for developers, so someone saw more than a regular user and
 * couldn't tell why. Purple marks them all, in one colour (`--pnv-developer`),
 * two ways:
 *
 *  - **Tabs and menu items: a purple label** (#856), no badge, stripe or bar,
 *    which would crowd a tab bar or a menu row. `DeveloperLabel` (or
 *    `DEVELOPER_LABEL_STYLE` where the whole row is the label, such as a tab)
 *    draws it; the tooltip starts "Developer:" (`developerTip`) and the
 *    accessible name ends ", developer" (", developer tab" for a tab).
 *  - **Settings rows and group headings: this badge**, with a tooltip that
 *    explains itself. Two readings, chosen by `audience`:
 *     - "developer-mode" (default): shown because developer mode is on. For
 *       things that appear only while it is on.
 *     - "developers": a developer's setting. For the Developer section's own
 *       settings, which are listed whether or not the mode is on.
 *
 * Settings ▸ Developer says at its top what the purple means. The list of
 * everything developer mode changes is in docs/settings-etiquette.md, and the
 * rule in docs/ui-style-conventions.md; a new developer-only thing is added
 * there and gets one of these marks.
 */

import type { CSSProperties, ReactNode } from "react";

export const DEVELOPER_BADGE_COLOR = "var(--pnv-developer)";

/**
 * The purple label of a developer tab or menu item (#856), defined once: to
 * change how developer tabs and menu items look, change it here.
 */
export const DEVELOPER_LABEL_STYLE: CSSProperties = { color: DEVELOPER_BADGE_COLOR };

/** A developer tab or menu item's tooltip: "Developer: …". */
export function developerTip(text: string): string {
  return `Developer: ${text}`;
}

/**
 * A developer menu item's name, in purple, read aloud with ", developer" at
 * its end (#856).
 */
export function DeveloperLabel({ children }: { children: ReactNode }) {
  return (
    <span data-developer="true" style={DEVELOPER_LABEL_STYLE}>
      {children}
      <span className="pnv-sr-only">, developer</span>
    </span>
  );
}

const TITLES = {
  "developer-mode": "Developer mode: shown because developer mode is on; regular users don't see this",
  developers: "Developer setting: regular users don't need it",
} as const;

export function DeveloperBadge({
  audience = "developer-mode",
  style,
}: {
  audience?: keyof typeof TITLES;
  style?: CSSProperties;
}) {
  return (
    <span
      data-testid="developer-badge"
      data-audience={audience}
      data-tip={TITLES[audience]}
      style={{
        display: "inline-block",
        fontSize: "var(--pnv-fs-10)",
        lineHeight: "14px",
        fontWeight: 600,
        letterSpacing: "0.02em",
        color: DEVELOPER_BADGE_COLOR,
        border: `1px solid ${DEVELOPER_BADGE_COLOR}`,
        borderRadius: 3,
        padding: "0 4px",
        marginLeft: 6,
        verticalAlign: "middle",
        whiteSpace: "nowrap",
        cursor: "help",
        ...style,
      }}
    >
      Developer
    </span>
  );
}
