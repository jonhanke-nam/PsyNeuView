/**
 * The Inspector's Controller section for a composition (#658): what its
 * controller monitors and controls, with Edit controller… and Remove
 * controller; or, with none, "Add a controller to this composition…".
 */

import { Button } from "@/components/common/Button";
import { FoldSection } from "@/components/common/FoldSection";
import { controllerItemsFor } from "@/components/graph/controllerMenuItems";
import { useModelStore } from "@/stores/modelStore";
import type { CompositionControlInfo } from "@/utils/controllerSpec";

/** The model view's Controller header (#865): folded, saying "none", with no controller. */
export function controllerFold(info: CompositionControlInfo | undefined): { defaultOpen: boolean; note?: string } {
  return info?.controller ? { defaultOpen: true } : { defaultOpen: false, note: "none" };
}

export function ControllerSection({
  composition,
  fontPx,
  fold,
}: {
  composition: string | undefined;
  fontPx: (n: number) => number;
  /** A foldable section (#865) remembered under this name: folded, and "none" in its header, when there is no controller. */
  fold?: string;
}) {
  const info = useModelStore((s) => (composition ? s.compositionControl[composition] : undefined));
  if (!composition || !info) return null;
  const items = controllerItemsFor(composition)!;
  const ctrl = info.controller;
  const settings = ctrl?.settings;
  const line = { fontSize: fontPx(12), color: "var(--pnv-text-secondary)", marginBottom: 3, paddingLeft: 4 };
  const body = (
    <>
      {ctrl ? (
        <>
          <div style={line}>
            <strong>{ctrl.name}</strong>
            {settings?.type && <span style={{ color: "var(--pnv-text-faint)", marginLeft: 6 }}>{settings.type}</span>}
          </div>
          {!!settings?.monitored?.length && (
            <div style={line}>Monitors: {settings.monitored.map((m) => `${m.node.replace(/-\d+$/, "")} ${m.port}`).join(", ")}</div>
          )}
          {settings?.controlSignals?.map((s, i) => (
            <div key={i} style={line} data-testid={`inspector-controller-signal-${i}`}>
              Controls {s.node.replace(/-\d+$/, "")} {s.parameter}
              {s.values && `: tries ${s.values.join(", ")}`}
              {s.range && `: tries ${s.range.start} to ${s.range.stop} in steps of ${s.range.step}`}
            </div>
          ))}
        </>
      ) : (
        <div style={{ ...line, color: "var(--pnv-text-muted)" }}>
          None. A controller adjusts parameters before each trial to do best by an objective.
        </div>
      )}
      <div style={{ display: "flex", gap: 6, marginTop: 6, paddingLeft: 4 }}>
        <Button kind="secondary" data-testid="inspector-controller-open" onClick={items.onOpen}>{items.openLabel}</Button>
        {items.onRemove && (
          <Button kind="secondary" data-testid="inspector-controller-remove" onClick={items.onRemove}>Remove controller</Button>
        )}
      </div>
    </>
  );
  if (fold) {
    return (
      <FoldSection section={fold} title="Controller" {...controllerFold(info)} fontPx={fontPx} testId="inspector-controller">
        {body}
      </FoldSection>
    );
  }
  return (
    <div data-testid="inspector-controller" style={{ marginBottom: 16 }}>
      <div style={{ fontSize: fontPx(12), fontWeight: 600, color: "var(--pnv-text-body)", marginBottom: 6, borderBottom: "1px solid var(--pnv-border-faint)", paddingBottom: 3 }}>
        Controller
      </div>
      {body}
    </div>
  );
}
