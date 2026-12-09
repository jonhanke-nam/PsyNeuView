/**
 * Add, replace and remove a composition's controller in the model file (#658).
 *
 * Each is one structural change on the server and one history step here, so
 * one Undo takes the whole controller back out (or puts the old one back).
 */

import { useModelStore } from "@/stores/modelStore";
import { recordAction } from "@/utils/history";
import { modelViewOptions } from "@/utils/showGraphLoadRequest";
import { controllerChange, type ControllerDraft } from "@/utils/controllerSpec";

async function apply(changes: Record<string, unknown>, step: string): Promise<string | null> {
  const { filePath } = useModelStore.getState();
  if (!filePath) return "No model is open";
  try {
    await useModelStore.getState().flushBuffer();
    const resp = await fetch("/api/model/structural-change", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file_path: filePath, changes, ...modelViewOptions() }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) return data.detail || "The file couldn't be changed";
    const { setSource, loadModelFromServer } = useModelStore.getState();
    setSource(data.source);
    // The step is named for what was done, so Undo says what it undoes.
    loadModelFromServer(data.model, data.layout, undefined, undefined, undefined, { step });
    if (data.model?.error) return `The model didn't build with this controller: ${data.model.error}. Undo takes it back out.`;
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

/** Write the draft as the composition's controller, replacing any it has. */
export function setController(composition: string, draft: ControllerDraft, replacing: boolean): Promise<string | null> {
  const step = `${replacing ? "Changed" : "Added"} the controller of ${composition}`;
  recordAction(step);
  return apply(controllerChange(composition, draft), step);
}

/** Take the composition's controller out of the file. */
export function removeController(composition: string): Promise<string | null> {
  const step = `Removed the controller of ${composition}`;
  recordAction(step);
  return apply({ action: "remove_controller", composition }, step);
}

/**
 * The composition the canvas background stands for: the one the graph is
 * showing (the model's outermost, unless another was chosen), when it is one
 * PsyNeuView can add a controller to.
 */
export function canvasComposition(): string | undefined {
  const { compositionControl, compositionNames, activeComposition } = useModelStore.getState();
  const comp = activeComposition ?? compositionNames[0];
  return comp && compositionControl[comp] ? comp : undefined;
}
