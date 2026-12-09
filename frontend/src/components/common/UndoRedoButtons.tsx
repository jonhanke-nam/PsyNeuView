/**
 * Undo/Redo buttons for the toolbar.
 * Shows clickable undo/redo with tooltips showing the action description.
 * Also shows the history depth count.
 *
 * The buttons call the same step the Undo / Redo shortcuts run. They used to
 * fake a keydown on `window`, which the shortcut listener no longer acted on
 * (found by the orientation walkthrough's undo step, #1313): the buttons were
 * enabled, clicked, and did nothing.
 *
 * The tooltips name the keys as they are on this platform, and as rebound in
 * Settings: ⌘Z on a Mac, Ctrl+Z elsewhere (#409).
 *
 * When the last thing to happen was the canvas re-fitting itself to its
 * space (#533), Undo takes that back first, and the tooltip says so: "Undo
 * re-fit". Redo likewise (utils/viewUndo.ts).
 */

import { applyHistoryStep } from "@/hooks/useUndoRedo";
import { useHistoryStore } from "@/stores/historyStore";
import { useShortcutKeys } from "@/shortcuts/useAppShortcuts";
import { REFIT_LABEL, redoableRefit, undoableRefit, useViewUndoStore } from "@/utils/viewUndo";

export function UndoRedoButtons() {
  // Read the history so a model step makes this re-render; the re-fit's
  // entry is live only on the step it was recorded on.
  useHistoryStore((s) => s.past[s.past.length - 1]);
  useHistoryStore((s) => s.future.length);
  const refitUndo = useViewUndoStore((s) => undoableRefit(s) !== null);
  const refitRedo = useViewUndoStore((s) => redoableRefit(s) !== null);
  const canUndo = useHistoryStore((s) => s.past.length > 1) || refitUndo;
  const canRedo = useHistoryStore((s) => s.future.length > 0) || refitRedo;
  const modelUndoDesc = useHistoryStore((s) => {
    if (s.past.length <= 1) return null;
    return s.past[s.past.length - 1]?.description;
  });
  const modelRedoDesc = useHistoryStore((s) => {
    if (s.future.length === 0) return null;
    return s.future[0]?.description;
  });
  const undoDesc = refitUndo ? REFIT_LABEL : modelUndoDesc;
  const redoDesc = refitRedo ? REFIT_LABEL : modelRedoDesc;
  const historyDepth = useHistoryStore((s) => s.past.length - 1);
  const undoKeys = useShortcutKeys("history.undo");
  const redoKeys = useShortcutKeys("history.redo");

  const handleUndo = () => void applyHistoryStep(false);
  const handleRedo = () => void applyHistoryStep(true);

  return (
    // #109: the pair stands as tall as the toolbar's other buttons (Layout ▾,
    // Open ▾), the arrows keeping their size.
    <div style={{ display: "flex", alignItems: "stretch", alignSelf: "stretch", gap: 2 }}>
      <button
        onClick={handleUndo}
        data-testid="undo-button"
        disabled={!canUndo}
        data-tip={refitUndo ? `Undo ${REFIT_LABEL} (${undoKeys})` : undoDesc ? `Undo: ${undoDesc} (${undoKeys})` : "Nothing to undo"}
        aria-label={refitUndo ? `Undo ${REFIT_LABEL} (${undoKeys})` : undoDesc ? `Undo: ${undoDesc} (${undoKeys})` : "Nothing to undo"}
        style={{
          fontSize: "var(--pnv-fs-14)",
          padding: "2px 6px",
          border: "1px solid var(--pnv-border)",
          borderRadius: "4px 0 0 4px",
          background: canUndo ? "var(--pnv-surface)" : "var(--pnv-surface-sunken)",
          color: canUndo ? "var(--pnv-text-body)" : "var(--pnv-text-faint)",
          cursor: canUndo ? "pointer" : "default",
          lineHeight: 1,
        }}
      >
        ↩
      </button>
      <button
        onClick={handleRedo}
        data-testid="redo-button"
        disabled={!canRedo}
        data-tip={refitRedo ? `Redo ${REFIT_LABEL} (${redoKeys})` : redoDesc ? `Redo: ${redoDesc} (${redoKeys})` : "Nothing to redo"}
        aria-label={refitRedo ? `Redo ${REFIT_LABEL} (${redoKeys})` : redoDesc ? `Redo: ${redoDesc} (${redoKeys})` : "Nothing to redo"}
        style={{
          fontSize: "var(--pnv-fs-14)",
          padding: "2px 6px",
          border: "1px solid var(--pnv-border)",
          borderLeft: "none",
          borderRadius: "0 4px 4px 0",
          background: canRedo ? "var(--pnv-surface)" : "var(--pnv-surface-sunken)",
          color: canRedo ? "var(--pnv-text-body)" : "var(--pnv-text-faint)",
          cursor: canRedo ? "pointer" : "default",
          lineHeight: 1,
        }}
      >
        ↪
      </button>
      {historyDepth > 0 && (
        <span style={{ fontSize: "var(--pnv-fs-10)", color: "var(--pnv-text-faint)", marginLeft: 4, alignSelf: "center" }}>
          {historyDepth}
        </span>
      )}
    </div>
  );
}
