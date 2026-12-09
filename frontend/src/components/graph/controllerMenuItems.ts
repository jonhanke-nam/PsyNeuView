/**
 * The controller items of a composition's menus (#658): "Add a controller to
 * this composition…", or "Edit controller…" and "Remove controller" when it
 * has one. Shared by the composition frame's menu, the canvas's menu (for the
 * composition the graph shows) and the Inspector.
 */

import { useControllerDialogStore } from "@/stores/controllerDialogStore";
import { useModelStore } from "@/stores/modelStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { canvasComposition, removeController } from "@/utils/controllerActions";

export interface ControllerMenuItems {
  openLabel: string;
  onOpen: () => void;
  /** Present when the composition has a controller to remove. */
  onRemove?: () => void;
}

/** The items for composition `composition` (its variable name), or null when PsyNeuView doesn't know it. */
export function controllerItemsFor(composition: string | undefined, onDone: () => void = () => {}): ControllerMenuItems | null {
  if (!composition) return null;
  const info = useModelStore.getState().compositionControl[composition];
  if (!info) return null;
  return {
    openLabel: info.controller ? "Edit controller…" : "Add a controller to this composition…",
    onOpen: () => {
      onDone();
      useControllerDialogStore.getState().open(composition);
    },
    onRemove: info.controller
      ? () => {
          onDone();
          void removeController(composition).then((err) => {
            if (err) useNotificationStore.getState().addNotification("error", err);
          });
        }
      : undefined,
  };
}

/** The items for the composition the canvas background stands for. */
export function canvasControllerItems(onDone: () => void): ControllerMenuItems | null {
  return controllerItemsFor(canvasComposition(), onDone);
}
