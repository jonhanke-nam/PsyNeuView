/**
 * Which foldable sections (#865) the user has opened or folded, for each model
 * while the app is open. A section nobody has touched shows as it starts:
 * open, or folded when it has nothing in it.
 */
import { create } from "zustand";

interface State {
  /** "<model>\n<section>" → whether it is open. */
  open: Record<string, boolean>;
  setOpen: (key: string, open: boolean) => void;
}

export const sectionKey = (model: string | null, section: string) => `${model ?? ""}\n${section}`;

/** Whether a section shows open: as the user left it for this model, else as it starts. */
export const foldIsOpen = (open: Record<string, boolean>, model: string | null, section: string, defaultOpen: boolean): boolean =>
  open[sectionKey(model, section)] ?? defaultOpen;

export const useSectionFolds = create<State>((set) => ({
  open: {},
  setOpen: (key, open) => set((st) => ({ open: { ...st.open, [key]: open } })),
}));
