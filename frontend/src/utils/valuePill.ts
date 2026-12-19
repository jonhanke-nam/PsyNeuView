/**
 * What a node's value pill says while stepping through a run (#609).
 *
 * In plain words, not code: each element's name and its value, rounded to
 * three places, joined by " · " — "response_red 0.917 · response_green 0.083"
 * — where it used to read `{response_red:0.9172, response_green:0.0828}`.
 * With no names, the numbers alone, "1 · 0". A value with more than one
 * dimension keeps its brackets, since they are what show its shape. The pill
 * shortens a long value with "…"; its tooltip has the whole of it.
 */

/** PsyNeuLink wraps a port's value as [[v0, v1, …]]: the inner list. */
function unwrap(value: unknown): unknown {
  let v = value;
  while (Array.isArray(v) && v.length === 1 && Array.isArray(v[0])) v = v[0];
  return v;
}

/** A number to three places, without trailing zeros: 0.9172 → "0.917", 1 → "1". */
export function pillNumber(n: unknown): string {
  if (typeof n !== "number") return String(n);
  if (!Number.isFinite(n)) return String(n);
  const r = Math.round(n * 1000) / 1000;
  return String(Object.is(r, -0) ? 0 : r);
}

function roundDeep(v: unknown): unknown {
  if (typeof v === "number") return Number(pillNumber(v));
  if (Array.isArray(v)) return v.map(roundDeep);
  return v;
}

/** The pill's text in full: names and values, no braces (see the file's note). */
export function valuePillText(value: unknown, labels: string[] | null): string {
  const flat = unwrap(value);
  if (typeof flat === "number") return pillNumber(flat);
  if (Array.isArray(flat) && flat.every((x) => typeof x === "number" || typeof x === "boolean")) {
    if (labels && labels.length === flat.length) {
      // A name left blank shows its place instead (#827).
      return flat.map((x, i) => `${labels[i] || i} ${pillNumber(x)}`).join(" · ");
    }
    return flat.map(pillNumber).join(" · ");
  }
  const json = JSON.stringify(roundDeep(value));
  return json === undefined ? "" : json;
}

/** The longest the pill's text runs before "…"; the tooltip has the rest. */
export const PILL_MAX_CHARS = 60;

/** The pill's text, shortened to `max` characters with "…" when longer. */
export function shortPillText(text: string, max = PILL_MAX_CHARS): string {
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
}

/** "2 values" / "1 value" / "a 3 × 4 grid of values": a port's shape in words. */
export function shapeInWords(shape: number[] | undefined): string {
  const dims = (shape ?? []).filter((d) => d > 1 || (shape ?? []).length === 1);
  if (dims.length === 0) return "1 value";
  if (dims.length === 1) return `${dims[0]} value${dims[0] === 1 ? "" : "s"}`;
  return `a ${dims.join(" × ")} grid of values`;
}
