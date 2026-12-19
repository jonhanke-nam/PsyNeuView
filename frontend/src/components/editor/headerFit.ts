/**
 * How many pixels the code editor header's file name is short of (#606 B16).
 *
 * The name gives way first when the header row is tight (#111): the picker
 * shrinks, so the row's own scrollWidth says everything fits while the name
 * reads "my_model.p▾". The header counts this shortfall as overflow and folds.
 *
 * The name is the element marked `data-header-name`: the bundle picker (a
 * select), or plain text when the model has no side files.
 */

/** A native select's arrow, beyond its padding and border: about 21 px in Chromium and WebKit, less a little slack. */
export const SELECT_ARROW_PX = 18;

/** Pixels a select showing `textWidth` of text needs, with its padding and border, beyond its `width`. */
export function selectShortfall(width: number, textWidth: number, chrome: number): number {
  return Math.max(0, Math.ceil(textWidth + chrome + SELECT_ARROW_PX - width));
}

let canvas: HTMLCanvasElement | null = null;
function textWidth(text: string, el: Element): number {
  canvas ??= document.createElement("canvas");
  const ctx = canvas.getContext?.("2d");
  if (!ctx) return 0; // jsdom: no canvas, nothing to measure
  const cs = getComputedStyle(el);
  ctx.font = cs.font || `${cs.fontSize} ${cs.fontFamily}`;
  return ctx.measureText(text).width;
}

export function nameShortfall(cluster: HTMLElement): number {
  const name = cluster.querySelector<HTMLElement>("[data-header-name]");
  if (!name) return 0;
  if (name instanceof HTMLSelectElement) {
    const text = name.selectedOptions[0]?.text ?? "";
    const cs = getComputedStyle(name);
    const px = (v: string) => parseFloat(v) || 0;
    const chrome =
      px(cs.paddingLeft) + px(cs.paddingRight) + px(cs.borderLeftWidth) + px(cs.borderRightWidth);
    return selectShortfall(name.getBoundingClientRect().width, textWidth(text, name), chrome);
  }
  return Math.max(0, name.scrollWidth - name.clientWidth);
}
