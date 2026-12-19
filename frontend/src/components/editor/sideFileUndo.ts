/**
 * ⌘Z and ⇧⌘Z in a side file (#606 B7).
 *
 * PsyNeuView's undo covers the model: its code, graph and layout, so it takes
 * ⌘Z in the code editor too (shortcuts/registry.ts). A side file shown in the
 * editor (a layout or element names file) is plain text saved on its own, not
 * a step of the model's history, so there ⌘Z undid the model instead of the
 * typing. While that editor has the focus, its own text undo answers.
 */

import { redo, undo } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";

/** The class on the side-file editor's wrapper (CodeEditor.tsx). */
export const SIDE_FILE_EDITOR_CLASS = "pnv-side-file-editor";

/** Undo or redo in the side-file editor when it has the focus; false when it hasn't. */
export function sideFileHistoryStep(isRedo: boolean, focused: Element | null = document.activeElement): boolean {
  const cm = focused?.closest?.(`.${SIDE_FILE_EDITOR_CLASS} .cm-editor`);
  if (!(cm instanceof HTMLElement)) return false;
  const view = EditorView.findFromDOM(cm);
  if (!view) return false;
  if (!view.state.readOnly) (isRedo ? redo : undo)(view);
  return true;
}
