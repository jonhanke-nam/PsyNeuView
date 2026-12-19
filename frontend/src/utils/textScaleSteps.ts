/**
 * The steps of a panel's own text size (#503, #897): 80% to 150% in tens,
 * 100% normal. The editor and the Inspector each keep one (uiStore), and
 * TextSizeControl draws it.
 */

export const TEXT_SCALE_MIN = 0.8;
export const TEXT_SCALE_MAX = 1.5;
export const TEXT_SCALE_STEP = 0.1;

const round = (v: number) => Math.round(v * 10) / 10;

/** Within the range; a stored value that isn't a number reads as 100%. */
export function clampTextScale(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return Math.min(TEXT_SCALE_MAX, Math.max(TEXT_SCALE_MIN, v));
}

export const largerTextScale = (v: number) => Math.min(TEXT_SCALE_MAX, round(v + TEXT_SCALE_STEP));
export const smallerTextScale = (v: number) => Math.max(TEXT_SCALE_MIN, round(v - TEXT_SCALE_STEP));
export const atTextScaleMin = (v: number) => v <= TEXT_SCALE_MIN + 1e-9;
export const atTextScaleMax = (v: number) => v >= TEXT_SCALE_MAX - 1e-9;
