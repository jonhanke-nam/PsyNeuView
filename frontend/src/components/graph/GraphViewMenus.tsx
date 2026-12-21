/**
 * The graph toolbar's view menus (#607): Show ▾, Nodes ▾, Lines ▾, Colors ▾.
 *
 * They replace Advanced Graph View Options ▾ (#123), which mixed how nodes
 * look, how they are arranged and what the model shows, and Graph Style ▾
 * (#863). What is in the graph comes first (Show), then how it looks:
 *
 *   Show ▾    Controller, Learning, Interface nodes (CIMs), Inactive lines;
 *             each rebuilds the graph (PsyNeuLink's show_controller,
 *             show_learning and show_cim).
 *   Nodes ▾   Names; Type and role tags, with Full type names under it (it
 *             needs the tags); Color by role; Dimensions; Run order; Ports;
 *             Expand all and Collapse all.
 *   Lines ▾   Style ▸ Angled / Step / Smooth; Direction arrows, with the
 *             arrowheads' size and placement; Line names; Spread shared
 *             lines, with the gap between them; Scheduling arrows… and the
 *             other line settings, in Settings.
 *   Colors ▾  the color for each kind of node and line, with Apply and
 *             Reset (the Graph Style panel, colors only).
 *
 * The Layered direction and the flips are in the layout switch's menus
 * (LayoutSwitch). Every option here is remembered across launches
 * (graphSettingsStore). Each menu stays open while you tick boxes.
 */

import { useGraphSettings, EDGE_ROUTING_OPTIONS } from "@/stores/graphSettingsStore";
import { useModelStore } from "@/stores/modelStore";
import { useUserLayoutStylesStore } from "@/stores/userLayoutStylesStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { rebuildGraph } from "@/utils/graphView";
import { Button } from "@/components/common/Button";
import { useDismiss } from "@/components/common/dialog/useDismiss";
import { openSettings } from "@/components/common/settings/sections";
import { useT } from "@/i18n/language";
import { GraphStylePanel } from "./GraphStylePanel";
import {
  Actions,
  Choice,
  GraphMenuButton,
  GraphMenuPanel,
  Group,
  Toggle,
  hintStyle,
  selectStyle,
  useGraphMenu,
} from "./graphMenuParts";

/** Show ▾: the parts of the model the graph shows; each rebuilds it. */
export function ShowMenu() {
  const menu = useGraphMenu();
  useDismiss(menu.open, menu.close);
  const g = useGraphSettings();
  // Each of these rebuilds the graph, from the code in the editor (#780).
  // #607 B5: a rebuild that fails says so, and the box goes back, so the
  // menu never says the graph shows what it doesn't.
  const flip = (set: (v: boolean) => void, what: string) => (v: boolean) => {
    set(v);
    void rebuildGraph().then((why) => {
      if (typeof why !== "string") return;
      // Code that doesn't build: the choice stays, and the graph takes it
      // once the code builds again (#780); the graph's banner says why.
      if (useModelStore.getState().graphIsStale) return;
      set(!v);
      useNotificationStore.getState().addNotification("error", `${what} couldn't be ${v ? "shown" : "hidden"}: ${why}`, { key: "graph-show" });
    });
  };
  return (
    <div ref={menu.rootRef} style={{ position: "relative", display: "inline-block" }}>
      <GraphMenuButton menu={menu} label="Show" tip="What the graph shows: the controller, learning, interface nodes, inactive lines" testId="graph-show-button" />
      <GraphMenuPanel menu={menu} title="Show in the graph" role="dialog" data-testid="graph-show-menu" width={300}>
        <Group note="Each item rebuilds the graph">
          <Toggle
            testId="graph-view-option-controller"
            label="Controller"
            hint="The controller and its control lines"
            checked={g.showController}
            onChange={flip(g.setShowController, "The controller")}
          />
          <Toggle
            testId="graph-view-option-learning"
            label="Learning"
            hint="Learning mechanisms and their lines"
            checked={g.showLearning}
            onChange={flip(g.setShowLearning, "Learning")}
          />
          <Toggle
            testId="graph-view-option-cims"
            label="Interface nodes (CIMs)"
            hint="Where values enter and leave each composition: its input and output CompositionInterfaceMechanisms"
            checked={g.showCIMs}
            onChange={flip(g.setShowCIMs, "The interface nodes")}
          />
          <Toggle
            testId="graph-view-option-inactive"
            label="Inactive lines"
            hint="Projections not in use, red and dashed"
            checked={g.showInactive}
            onChange={flip(g.setShowInactive, "The inactive lines")}
          />
        </Group>
      </GraphMenuPanel>
    </div>
  );
}

/** Nodes ▾: what each node shows. */
export function NodesMenu() {
  const t = useT();
  const menu = useGraphMenu();
  useDismiss(menu.open, menu.close);
  const g = useGraphSettings();
  const expandAll = () => {
    const labels = useModelStore
      .getState()
      .nodes.filter((n) => n.type === "mechanismNode")
      .map((n) => (n.data as { label?: string } | undefined)?.label || n.id);
    useGraphSettings.getState().expandAllNodes(labels);
  };
  return (
    <div ref={menu.rootRef} style={{ position: "relative", display: "inline-block" }}>
      <GraphMenuButton menu={menu} label="Nodes" tip={t("What each node shows: names, tags, colors, sizes, run order, ports")} testId="graph-nodes-button" />
      <GraphMenuPanel menu={menu} title="Nodes" role="dialog" data-testid="graph-nodes-menu" width={320}>
        {(close) => (
          <Group>
            <Toggle
              testId="graph-view-option-names"
              label="Names"
              hint="The name of each node"
              checked={g.showNodeNames}
              onChange={(v) => g.setShowNodeNames(v)}
            />
            <Toggle
              testId="graph-view-option-elements"
              label="Type and role tags"
              hint="The small tags on a node, and its function"
              checked={g.showNodeElements}
              onChange={(v) => g.setShowNodeElements(v)}
            />
            {/* #607 B10: it changes the tags, so it is under them, and off while they are. */}
            <Toggle
              testId="graph-view-option-types"
              label="Full type names"
              hint="TransferMechanism rather than Transfer, in the tags"
              checked={g.showFullTypes}
              indent
              disabledReason={g.showNodeElements ? null : "Turn on Type and role tags first: the full names are in the tags"}
              onChange={(v) => g.setShowFullTypes(v)}
            />
            <Toggle
              testId="graph-view-option-roles"
              label={t("Color by role")}
              hint={t("Input, output, control… colors; off, by type")}
              checked={g.colorByRole}
              onChange={(v) => g.setColorByRole(v)}
            />
            <Toggle
              testId="graph-view-option-dims"
              label="Dimensions"
              hint="The size of each port's value, on nodes and line labels"
              checked={g.showDimensions}
              onChange={(v) => g.setShowDimensions(v)}
            />
            <Toggle
              testId="graph-view-option-order"
              label="Run order"
              hint="Each node's execution phase in a run, without running"
              checked={g.showExecutionOrder}
              onChange={(v) => g.setShowExecutionOrder(v)}
            />
            {/* The one Show ports switch (#112): its test id is the one it had on the toolbar. */}
            <Toggle
              testId="toolbar-show-ports"
              label="Ports"
              hint="Port dots on nodes"
              checked={g.showPortDots}
              onChange={(v) => g.setShowPortDots(v)}
            />
            <Actions hint="Open every node to show its ports and function, or fold them all">
              <Button kind="small" onClick={expandAll} data-testid="graph-view-option-expand-all">
                Expand all
              </Button>
              <Button kind="small" onClick={() => useGraphSettings.getState().collapseAllNodes()} data-testid="graph-view-option-collapse-all">
                Collapse all
              </Button>
            </Actions>
            {/* One control per setting (#42): the outline widths live in Settings. */}
            <SettingsLink testId="style-node-outlines-link" label="Node outlines…" hint="Outline widths: in Settings ▸ Appearance" close={close} />
          </Group>
        )}
      </GraphMenuPanel>
    </div>
  );
}

/** Lines ▾: how the lines between nodes are drawn. */
export function LinesMenu() {
  const menu = useGraphMenu();
  useDismiss(menu.open, menu.close);
  const g = useGraphSettings();
  // #914: a style of your own arranging the model may set the line style.
  const active = useUserLayoutStylesStore((s) => s.active);
  const autoLayout = useModelStore((s) => s.autoLayout);
  const styleLines = autoLayout && active?.lines ? active : null;
  return (
    <div ref={menu.rootRef} style={{ position: "relative", display: "inline-block" }}>
      <GraphMenuButton menu={menu} label="Lines" tip="How lines are drawn: their style, arrowheads, names and spacing" testId="graph-lines-button" />
      <GraphMenuPanel menu={menu} title="Lines" role="dialog" data-testid="graph-lines-menu" width={340}>
        {(close) => (
          <Group>
            <Choice
              label="Style"
              hint={styleLines ? `Set by your automatic style "${styleLines.name}"` : "How lines run between nodes"}
              htmlFor="graph-view-option-edge-style"
            >
              <select
                id="graph-view-option-edge-style"
                data-testid="graph-view-option-edge-style"
                value={styleLines?.lines ?? g.edgeRouting}
                disabled={!!styleLines}
                onChange={(e) => g.setEdgeRouting(e.target.value as typeof g.edgeRouting)}
                style={selectStyle(!styleLines)}
              >
                {EDGE_ROUTING_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value} title={o.hint}>
                    {o.label}
                  </option>
                ))}
              </select>
            </Choice>
            <Toggle
              testId="graph-view-option-arrows"
              label="Direction arrows"
              hint="Arrowheads on each line, pointing the way it runs"
              checked={g.showArrowheads}
              onChange={(v) => g.setShowArrowheads(v)}
            />
            {/* Moved here from Graph Style (#607): how the arrowheads look. */}
            <div style={{ paddingLeft: 22 }}>
              <Choice label="Arrowhead size" hint="How big each arrowhead is" htmlFor="graph-view-option-arrowhead-size">
                <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <input
                    id="graph-view-option-arrowhead-size"
                    type="range"
                    data-testid="style-arrowhead-size"
                    min={3}
                    max={12}
                    step={1}
                    value={g.arrowheadSize}
                    disabled={!g.showArrowheads}
                    onChange={(e) => g.setArrowheadSize(Number(e.target.value))}
                    style={{ width: 90 }}
                  />
                  <span style={{ fontFamily: "var(--pnv-font-mono)", minWidth: 20, textAlign: "right", fontSize: "var(--pnv-fs-11)" }}>{g.arrowheadSize}</span>
                </span>
              </Choice>
              <Choice label="Arrowhead placement" hint="Where along the line it sits" htmlFor="graph-view-option-arrowhead-placement">
                <select
                  id="graph-view-option-arrowhead-placement"
                  data-testid="style-arrowhead-placement"
                  value={g.arrowheadPosition}
                  disabled={!g.showArrowheads}
                  onChange={(e) => g.setArrowheadPosition(Number(e.target.value))}
                  style={selectStyle(g.showArrowheads)}
                >
                  <option value={0.15}>Near source</option>
                  <option value={0.5}>Middle</option>
                  <option value={0.85}>Near target</option>
                </select>
              </Choice>
            </div>
            <Toggle
              testId="graph-view-option-line-names"
              label="Line names"
              hint="Each projection's name beside its line"
              checked={g.showProjectionNames}
              onChange={(v) => g.setShowProjectionNames(v)}
            />
            <Toggle
              testId="graph-view-option-bundle-edges"
              label="Spread shared lines"
              hint="Fan out lines leaving the same node, so each reads apart"
              checked={g.bundleEdges}
              onChange={(v) => g.setBundleEdges(v)}
            />
            {/* Moved here from Graph Style (#607): the gap between lines. */}
            <div style={{ paddingLeft: 22 }}>
              <Choice label="Gap between lines" hint="How far apart lines side by side run" htmlFor="graph-view-option-lane-gap">
                <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <input
                    id="graph-view-option-lane-gap"
                    type="range"
                    data-testid="style-edge-lane-gap"
                    min={4}
                    max={40}
                    step={2}
                    value={g.edgeLaneGap}
                    onChange={(e) => g.setEdgeLaneGap(Number(e.target.value))}
                    style={{ width: 90 }}
                  />
                  <span style={{ fontFamily: "var(--pnv-font-mono)", minWidth: 20, textAlign: "right", fontSize: "var(--pnv-fs-11)" }}>{g.edgeLaneGap}</span>
                </span>
              </Choice>
            </div>
            {/* One control per setting (docs/settings-and-mac-app.md): these are in Settings. */}
            <SettingsLink
              testId="graph-view-option-scheduling-arrows"
              label="Scheduling arrows…"
              hint="The dashed before / after arrows: in Settings ▸ Appearance"
              close={close}
            />
            <SettingsLink
              testId="style-edge-line-link"
              label="Line width and gap from nodes…"
              hint="In Settings ▸ Appearance ▸ Lines between nodes"
              close={close}
            />
          </Group>
        )}
      </GraphMenuPanel>
    </div>
  );
}

/** Colors ▾: the color for each kind of node and line. */
export function ColorsMenu() {
  const t = useT();
  const menu = useGraphMenu();
  useDismiss(menu.open, menu.close);
  return (
    <div ref={menu.rootRef} style={{ position: "relative", display: "inline-block" }}>
      <GraphMenuButton menu={menu} label={t("Colors")} tip={t("The color for each kind of node and line")} testId="graph-colors-button" />
      <GraphMenuPanel menu={menu} title={t("Colors")} role="dialog" data-testid="graph-colors-menu" width={320}>
        <GraphStylePanel />
      </GraphMenuPanel>
    </div>
  );
}

/** A link to Settings ▸ Appearance; the menu closes first. */
function SettingsLink({ testId, label, hint, close }: { testId: string; label: string; hint: string; close: () => void }) {
  return (
    <div style={{ padding: "4px 0" }}>
      <Button
        kind="link"
        data-testid={testId}
        onClick={() => {
          close();
          openSettings("appearance");
        }}
        style={{ fontSize: "var(--pnv-fs-12)" }}
      >
        {label}
      </Button>
      <div style={hintStyle}>{hint}</div>
    </div>
  );
}
