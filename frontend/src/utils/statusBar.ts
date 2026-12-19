/**
 * The words of the status bar under the toolbar (#605): the counts with
 * correct singulars, the warning badge in its two styles, and which line a
 * warning's "Go to line" goes to. Pure, so each is tested without a page.
 */

/** "1 mechanism", "2 mechanisms". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export interface Counts {
  mechanismCount: number;
  projectionCount: number;
  /** Compositions nested inside the one viewed; for the whole file, all of them. */
  nestedCompositionCount?: number;
  compositionCount?: number;
}

/**
 * The viewed composition's counts: "4 mechanisms · 3 projections · 1 nested
 * composition" (nested only when there are any).
 */
export function viewedCountsText(c: Counts): string {
  const parts = [plural(c.mechanismCount, "mechanism"), plural(c.projectionCount, "projection")];
  if (c.nestedCompositionCount) parts.push(plural(c.nestedCompositionCount, "nested composition"));
  return parts.join(" · ");
}

/** The whole file's totals, in the unfolded view: "4 mechanisms · 3 projections · 2 compositions". */
export function fileCountsText(c: Counts): string {
  return [
    plural(c.mechanismCount, "mechanism"),
    plural(c.projectionCount, "projection"),
    plural(c.compositionCount ?? 0, "composition"),
  ].join(" · ");
}

interface DiagnosticsCounts extends Counts {
  compositionCounts?: Record<string, { mechanismCount: number; projectionCount: number; nestedCompositionCount: number }>;
}

/**
 * The counts for the composition on screen, by its key (a variable name, or
 * a nested one's cleaned name). A backend from before #605 sends only the
 * file's totals: those, then, and the bar says so by not naming a composition.
 */
export function countsFor(d: DiagnosticsCounts, key: string | null | undefined): Counts | null {
  if (!key || !d.compositionCounts) return null;
  return d.compositionCounts[key] ?? d.compositionCounts[key.replace(/-\d+$/, "")] ?? null;
}

/** Settings ▸ Appearance ▸ Status bar ▸ Warnings. */
export type WarningBadgeStyle = "symbol" | "symbol-words";
export const DEFAULT_WARNING_BADGE_STYLE: WarningBadgeStyle = "symbol";
export const WARNING_BADGE_STYLES: { id: WarningBadgeStyle; label: string }[] = [
  { id: "symbol", label: "Symbol (⚠ 1)" },
  { id: "symbol-words", label: "Symbol and words (⚠ 1 warning)" },
];
export function isWarningBadgeStyle(v: unknown): v is WarningBadgeStyle {
  return v === "symbol" || v === "symbol-words";
}

/** "⚠ 1", or with words "⚠ 1 warning" / "⚠ 2 warnings". */
export function warningBadgeText(n: number, style: WarningBadgeStyle): string {
  return style === "symbol-words" ? `⚠ ${plural(n, "warning")}` : `⚠ ${n}`;
}

/** What a screen reader says for the badge: "1 warning". */
export function warningBadgeLabel(n: number): string {
  return plural(n, "warning");
}

/** "1 warning: click to see it", "2 warnings: click to see them". */
export function warningBadgeTip(n: number): string {
  return `${plural(n, "warning")}: click to see ${n === 1 ? "it" : "them"}`;
}

/** Whether `name` appears in `text` as a whole identifier, not inside a longer one. */
export function mentionsIdentifier(text: string, name: string): boolean {
  if (!name) return false;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`).test(text);
}

/**
 * The line a warning's "Go to line" goes to (B6): the first variable the
 * warning names as a whole word that has a line. A variable `a` no longer
 * matches "a" inside "transfer". Null when it names none.
 */
export function warningLine(warning: string, vars: string[], lineMap: Record<string, number>): number | null {
  const v = vars.find((name) => lineMap[name] && mentionsIdentifier(warning, name));
  return v ? lineMap[v] : null;
}

/** "Loaded in 0.8 s", "Loaded in 12 s". */
export function loadedInText(ms: number): string {
  const sec = ms / 1000;
  return `Loaded in ${sec.toFixed(sec < 10 ? 1 : 0)} s`;
}
