/**
 * A run stopped at the limit on passes (#799), in the Run tab: what happened, why the trial
 * didn't end, and what would fix it. The limit is either the model's own or the one in Settings.
 */
import { useMemo } from "react";
import { Button } from "@/components/common/Button";
import { StoppedNote } from "@/components/common/StoppedNote";
import { openSettings } from "@/components/common/settings/sections";
import { useConditionCatalog } from "@/stores/conditionCatalogStore";
import { useModelStore } from "@/stores/modelStore";
import { useRunResults, type StoppedRun } from "@/stores/runResultsStore";
import { whyStopped } from "@/utils/scheduleWhy";
import { TroubleNote } from "./TroubleNote";

const keptWords = ({ trial, epoch }: StoppedRun) =>
  epoch ? "" : trial === 1 ? "No trial finished. " : trial === 2 ? "Trial 1 finished, and is below. " : `Trials 1 to ${trial - 1} finished, and are below. `;

/** `current`: the model is still the one that ran, so its schedule says why. */
export function RunStopped({ current }: { current: boolean }) {
  const stopped = useRunResults((s) => s.results?.stopped);
  const schedules = useModelStore((s) => s.schedules);
  const catalog = useConditionCatalog();
  const trouble = useMemo(() => stopped && whyStopped(schedules, stopped, catalog, current), [schedules, stopped, catalog, current]);
  if (!stopped) return null;
  if (!trouble) return <StoppedNote testId="run-stopped-at-limit" />; // its schedule isn't here to say why
  return (
    <TroubleNote alert testId="run-stopped-at-limit" trouble={trouble} fontPx={(n) => n}>
      <div>{keptWords(stopped)}You can step through all it recorded, trial {stopped.trial} included.</div>
      <Button kind="small" size="line" data-testid="run-stopped-at-limit-limit" style={{ margin: "3px 0" }} onClick={() => openSettings("general")}>
        Change the limit in Settings…
      </Button>
    </TroubleNote>
  );
}
