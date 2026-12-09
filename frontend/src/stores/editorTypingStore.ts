/**
 * When the person last typed in the code editor (#636). Messages round the
 * editor read it to hold still while keys are coming (utils/settle.ts).
 */
import { create } from "zustand";

interface EditorTypingState {
  /** `Date.now()` of the last keystroke in the editor; 0 before any. */
  lastTypedAt: number;
  typed: () => void;
}

export const useEditorTypingStore = create<EditorTypingState>((set) => ({
  lastTypedAt: 0,
  typed: () => set({ lastTypedAt: Date.now() }),
}));
