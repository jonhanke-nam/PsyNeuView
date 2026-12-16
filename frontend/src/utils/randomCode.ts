/** Random code and random changes to it, the same every run: for tests of what typing and an edit make together (#784). */

/** Numbers from 0 up to 1, the same for the same seed. */
export function randomFrom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Up to `most` lines, no two alike. */
export function lines(random: () => number, most: number): string[] {
  return Array.from({ length: 1 + Math.floor(random() * most) }, (_, i) => `line ${i}`);
}

/** `base` with one to three separate changes: lines put in, taken out or written over. `word` marks the new ones. */
export function changed(random: () => number, base: string[], word: string): string[] {
  const next = [...base];
  let made = 0;
  for (let n = 1 + Math.floor(random() * 3); n > 0; n--) {
    const at = Math.floor(random() * (next.length + 1));
    const out = random() < 0.5 ? Math.floor(random() * 3) : 0;
    const put = out && random() < 0.5 ? 0 : 1 + Math.floor(random() * 2);
    next.splice(at, out, ...Array.from({ length: put }, () => `${word} ${made++}`));
  }
  return next.length ? next : [`${word} ${made}`]; // Emptied is one empty line, as text.
}
