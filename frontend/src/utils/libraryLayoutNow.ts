/**
 * Whether the Library layout is on screen (#913, #991, #993). A module of its
 * own, with only the two stores it reads, so that History's Undo can ask
 * without importing customLayouts (an import cycle through the model store).
 */

import { useModelStore } from "@/stores/modelStore";
import { useLibraryLayoutStore } from "@/stores/libraryLayoutStore";

/** The open model's Library layout's file token, when one of its files holds it as shipped (#991). */
export function libraryTokenNow(): string | null {
  const store = useModelStore.getState();
  const lib = useLibraryLayoutStore.getState();
  if (!store.filePath || lib.filePath !== store.filePath || !lib.info?.shipped) return null;
  return lib.info.libraryToken ?? null;
}

/**
 * Whether the custom layout on screen is the open model's Library layout, as
 * PsyNeuView ships it (#913, #991): never a layout of the user's own, though
 * it be the model's first.
 */
export function onLibraryLayout(): boolean {
  const store = useModelStore.getState();
  if (!store.filePath || store.autoLayout) return false;
  const token = libraryTokenNow();
  const active = (store.sidecars?.layouts ?? []).find((v) => v.active && !v.missing);
  const activeToken = active ? active.token ?? (active.name === "Default" ? "Default" : active.name) : null;
  return !!token && activeToken === token;
}
