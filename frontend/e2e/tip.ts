/**
 * Finding a control by its tooltip (#662).
 *
 * The app's tooltips are its own (components/common/AppTooltip): the words
 * are in a `data-tip`, not a `title`, so Playwright's getByTitle no longer
 * finds them. `scope.locator(tip(text))` does what `scope.getByTitle(text)`
 * did, with the same matching: a string matches part of the tooltip, any
 * case, unless `{ exact: true }`; a regular expression matches as written.
 */
export function tip(text: string | RegExp, options?: { exact?: boolean }): string {
  return `internal:attr=[data-tip=${escape(text, !!options?.exact)}]`;
}

// As Playwright escapes getByTitle's text (escapeForAttributeSelector).
function escape(value: string | RegExp, exact: boolean): string {
  if (typeof value !== "string") {
    if (value.unicode || value.flags.includes("v")) return String(value);
    return String(value).replace(/(^|[^\\])(\\\\)*(["'`])/g, "$1$2\\$3").replace(/>>/g, "\\>\\>");
  }
  return `"${value.replace(/\\/g, "\\\\").replace(/["]/g, '\\"')}"${exact ? "s" : "i"}`;
}
