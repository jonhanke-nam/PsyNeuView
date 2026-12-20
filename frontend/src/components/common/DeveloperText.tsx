/**
 * Text about developer things, with the developer purple where it belongs
 * (#932, #934).
 *
 *  - **The lead.** A developer tooltip starts with a lead such as
 *    "Developer:", "Developer tab:" or "Developer setting:". It is drawn bold
 *    and purple. Nothing else in a tooltip gets a heading or a colour.
 *  - **The sentence that explains the purple.** In it, "purple" and
 *    "developer things" are drawn purple, at the normal weight, so the words
 *    show the colour they name ("Purple marks developer things").
 *
 * Which purple depends on what the text sits on: `--pnv-developer` on light
 * backgrounds (a panel, a dialog, Settings), `--pnv-tooltip-developer`, a
 * lighter purple, in the dark tooltip, where the regular one would be
 * unreadable (1.8:1). Both are checked in styles/textContrast.test.ts. The
 * colour carries no meaning on its own: the words say it.
 */

import { Fragment } from "react";

export type DeveloperTextPart = { text: string; kind: "lead" | "purple" | "plain" };

/** A developer lead at the start: "Developer:", "Developer tab:", "Developer setting:". */
const LEAD = /^Developer(?: [A-Za-z_]+){0,2}:/;
/** The words that name the colour, in the sentence that explains it. */
const PURPLE_WORDS = /\b(purple|developer things)\b/gi;

/** Whether a text starts with a developer lead (a developer tooltip). */
export function hasDeveloperLead(text: string): boolean {
  return LEAD.test(text);
}

/** A text cut into its lead, its purple words and the rest, in order. */
export function developerTextParts(text: string): DeveloperTextPart[] {
  const parts: DeveloperTextPart[] = [];
  let rest = text;
  const lead = LEAD.exec(rest);
  if (lead) {
    parts.push({ text: lead[0], kind: "lead" });
    rest = rest.slice(lead[0].length);
  }
  let at = 0;
  for (const m of rest.matchAll(PURPLE_WORDS)) {
    if (m.index! > at) parts.push({ text: rest.slice(at, m.index), kind: "plain" });
    parts.push({ text: m[0], kind: "purple" });
    at = m.index! + m[0].length;
  }
  if (at < rest.length) parts.push({ text: rest.slice(at), kind: "plain" });
  return parts;
}

/** The developer purple for a background: the page's, or the dark tooltip's. */
export function developerColor(on: "light" | "tooltip"): string {
  return on === "tooltip" ? "var(--pnv-tooltip-developer)" : "var(--pnv-developer)";
}

/** Draw `text` with its developer lead and purple words (see the top of this file). */
export function DeveloperText({ text, on }: { text: string; on: "light" | "tooltip" }) {
  const color = developerColor(on);
  return (
    <>
      {developerTextParts(text).map((p, i) =>
        p.kind === "plain" ? (
          <Fragment key={i}>{p.text}</Fragment>
        ) : (
          <span
            key={i}
            data-developer-text={p.kind}
            style={{ color, fontWeight: p.kind === "lead" ? 600 : undefined }}
          >
            {p.text}
          </span>
        ),
      )}
    </>
  );
}
