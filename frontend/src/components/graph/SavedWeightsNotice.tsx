/**
 * "Trained weights saved on Dec 9 (50 epochs)." (#672)
 *
 * A model with a `<model>.weights.yaml` beside it opens with the weights its
 * code sets; this strip asks whether to use the saved ones instead:
 *
 *   - Use trained weights: each saved projection is matched to the model's
 *     by name and shape; any that don't match are skipped and listed;
 *   - Start from the code's weights: nothing changes, and it isn't asked
 *     again this session;
 *   - ×: hidden until the model is next opened. Like every notice it takes
 *     no Escape (docs/dialog-inventory.md).
 *
 * Nothing is applied without an answer (docs/design-principles.md). It sits
 * between the graph toolbar and the canvas, as the layout-update strip does.
 */

import { useEffect, useState } from "react";
import { Button } from "@/components/common/Button";
import { DialogCloseButton } from "@/components/common/dialog/DialogHeader";
import { savedOn } from "@/stores/layoutUpdateStore";
import { useModelStore } from "@/stores/modelStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { useTrainedWeights } from "@/stores/trainedWeightsStore";

interface Skip {
  projection: string;
  reason: string;
}

export function SavedWeightsNotice() {
  const filePath = useModelStore((s) => s.filePath);
  const activeComposition = useModelStore((s) => s.activeComposition);
  const status = useTrainedWeights((s) => (s.path === filePath ? s.status : null));
  const refresh = useTrainedWeights((s) => s.refresh);
  const setStatus = useTrainedWeights((s) => s.set);
  const addNotification = useNotificationStore((s) => s.addNotification);
  const [busy, setBusy] = useState(false);
  const [hiddenFor, setHiddenFor] = useState<string | null>(null);

  useEffect(() => {
    setHiddenFor(null);
  }, [filePath]);
  // Asked again on every open, including the same model's (a demo reopened
  // from the menu starts again from its code): each load sets the
  // composition list anew.
  const loaded = useModelStore((s) => s.compositionNames);
  useEffect(() => {
    void refresh(filePath, useModelStore.getState().previewPath);
  }, [filePath, loaded, refresh]);

  const saved = status?.saved;
  if (!filePath || !status?.offerSaved || !saved || hiddenFor === filePath) return null;

  const answer = async (choice: "use" | "code") => {
    setBusy(true);
    try {
      const resp = await fetch("/api/model/weights/saved", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          file_path: filePath,
          composition_name: saved.compositionName || activeComposition || "",
          choice,
        }),
      });
      const out = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(out?.detail ?? resp.statusText);
      setStatus(filePath, out);
      if (choice === "code") return;
      const skipped: Skip[] = out.skipped ?? [];
      const applied: string[] = out.applied ?? [];
      if (applied.length === 0) {
        addNotification(
          "warning",
          `None of the saved weights fit this model, so it keeps the code's weights. ${skipped.map((s) => `${s.projection}: ${s.reason}`).join("; ")}`,
        );
      } else if (skipped.length > 0) {
        addNotification(
          "warning",
          `Using the trained weights for ${applied.join(", ")}. Skipped, keeping the code's weights: ${skipped.map((s) => `${s.projection} (${s.reason})`).join("; ")}.`,
        );
      } else {
        addNotification("success", `Using the trained weights (${applied.length} projection${applied.length === 1 ? "" : "s"}).`, 5000);
      }
    } catch (e) {
      addNotification("error", `Couldn't use the saved weights: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  };

  const when = saved.savedAt ? savedOn(saved.savedAt) : "an earlier date";
  const n = saved.epochs ?? 0;
  return (
    <div
      role="status"
      data-testid="saved-weights-notice"
      style={{
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "4px 8px 4px 12px",
        background: "var(--pnv-primary-tint)",
        borderBottom: "1px solid var(--pnv-primary-tint-border)",
        color: "var(--pnv-text)",
        fontSize: "var(--pnv-fs-12)",
        lineHeight: 1.5,
      }}
    >
      <span data-testid="saved-weights-message" style={{ flex: 1, minWidth: 0 }}>
        Trained weights saved on {when} ({n} epoch{n === 1 ? "" : "s"}).
        {saved.codeChangedSinceSave && (
          <> The code has changed since: they are matched by projection name and shape, and any that don't fit are skipped.</>
        )}
      </span>
      <Button
        kind="small"
        disabled={busy}
        data-testid="saved-weights-use"
        data-tip={`Use the weights in ${saved.file} for this session's Runs and Learns`}
        onClick={() => void answer("use")}
      >
        Use trained weights
      </Button>
      <Button
        kind="small"
        disabled={busy}
        data-testid="saved-weights-code"
        data-tip="Use the weights the code sets; not asked again this session"
        onClick={() => void answer("code")}
      >
        Start from the code's weights
      </Button>
      <DialogCloseButton
        onClick={() => setHiddenFor(filePath)}
        label="Dismiss"
        title="Hide until the model is next opened"
        inline
        opacity={0.7}
        testId="saved-weights-dismiss"
      />
    </div>
  );
}
