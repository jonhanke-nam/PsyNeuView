/**
 * Turn a node's "nearest label" switch on or off (#541) and save the choice in
 * the model's layout file. Separate from the store so the store needn't import
 * modelStore, which hydrates it on load.
 */

import { useModelStore } from "@/stores/modelStore";
import { useNearLabels } from "@/stores/nearLabelStore";

export function chooseNearLabels(node: string, on: boolean): void {
  useNearLabels.getState().set(node, on);
  const filePath = useModelStore.getState().filePath;
  if (!filePath) return;
  void fetch("/api/model/save-layout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ file_path: filePath, nearLabels: useNearLabels.getState().on }),
  }).catch(() => {
    // Not worth an error: the choice still holds for this session.
  });
}
