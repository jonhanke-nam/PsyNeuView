/**
 * The graph toolbar's layout switch (#607): `[Automatic ▾ │ Custom ▾]`.
 *
 * "Layout" means the graph's node positions only. The switch says where they
 * come from, and replaces Layout: Auto / Custom, Reset Custom Layout and the
 * layout style picker with its "applies in Auto" note:
 *
 *   - Clicking a word switches. Clicking its ▾ opens that half's menu; a thin
 *     divider before each ▾ shows the two click areas.
 *   - Automatic ▾: the automatic style, for this model only (the default is
 *     in Settings ▸ Appearance), and the Layered direction. The button reads
 *     just "Automatic" in the default style, "Automatic: Layered" otherwise.
 *     Radial and Force are listed only in Developer mode, in its purple.
 *   - Custom ▾: this model's custom layouts (the button names the one in use
 *     once there are two), New custom layout…, and the actions that move
 *     every node: Rearrange from the automatic style…, Flip up–down, Flip
 *     left–right, Tidy inputs and outputs. All ask first and can be undone.
 *
 * What each does is in utils/customLayouts.ts.
 */

import { useEffect, useRef, useState } from "react";
import { useModelStore } from "@/stores/modelStore";
import { useGraphSettings, type GraphDirection } from "@/stores/graphSettingsStore";
import { useUIStore } from "@/stores/uiStore";
import { useLibraryLayoutStore } from "@/stores/libraryLayoutStore";
import { useUserLayoutStylesStore } from "@/stores/userLayoutStylesStore";
import { useShowGraphTabStore } from "@/stores/showGraphTabStore";
import {
  automaticButtonText,
  listedLayoutStyles,
  useGraphLayoutDefaultStore,
} from "@/stores/graphLayoutDefaultStore";
import {
  chooseAutomaticStyle,
  chooseUserStyle,
  chooseDirection,
  deleteCustomLayout,
  FIRST_LAYOUT_NAME,
  layoutRows,
  makeCustomLayout,
  makeShowGraphLayout,
  MY_LAYOUT_NAME,
  saveLibraryLayout,
  needsFirstNameFor,
  renameCustomLayout,
  rowsButtonText,
  runCustomAction,
  showCustomLayout,
  showLibraryLayout,
  switchLayoutMode,
  tidyRefusal,
} from "@/utils/customLayouts";
import { Button } from "@/components/common/Button";
import { useDismiss } from "@/components/common/dialog/useDismiss";
import { openSettings } from "@/components/common/settings/sections";
import { ActionRow, Choice, GraphMenuPanel, Group, PickRow, hintStyle, selectStyle, useGraphMenu, type GraphMenuState } from "./graphMenuParts";
import { CustomLayoutNameDialog } from "./CustomLayoutNameDialog";
import { AutomaticStyleDialog } from "./AutomaticStyleDialog";

const CUSTOM_TIP = "Your own node positions. Kept automatically as you move nodes; switch to Automatic and back without losing them.";

const LIBRARY_TIP = "As PsyNeuView ships it, read only. Moving a node makes a layout of your own.";

/**
 * What the model's first layout is called until named: "My layout" for a
 * model with a Library layout (#991: the user's own, never "Library layout",
 * which is only ever the shipped one), "Original" otherwise.
 */
function useFirstLayoutName(): string {
  return useLibraryLayoutStore((s) => s.info?.shipped) ? MY_LAYOUT_NAME : FIRST_LAYOUT_NAME;
}

export function LayoutSwitch() {
  const filePath = useModelStore((s) => s.filePath);
  const auto = useModelStore((s) => s.autoLayout);
  const sidecars = useModelStore((s) => s.sidecars);
  // #991: which file is the Library layout can change with the model's
  // layouts (picking it writes one), so it is asked again when they change.
  useEffect(() => {
    void useLibraryLayoutStore.getState().refresh(filePath);
  }, [filePath, sidecars]);
  const library = useLibraryLayoutStore((s) => s.info);
  const style = useGraphSettings((s) => s.layoutStyle);
  const defaultStyle = useGraphLayoutDefaultStore((s) => s.style);
  const autoMenu = useGraphMenu();
  const customMenu = useGraphMenu();
  useDismiss(autoMenu.open, autoMenu.close);
  useDismiss(customMenu.open, customMenu.close);
  const autoHalf = useRef<HTMLDivElement | null>(null);
  const customHalf = useRef<HTMLDivElement | null>(null);
  // #914: a style of your own is named, unless it is the default.
  const activeOwn = useUserLayoutStylesStore((s) => s.active);
  const defaultOwn = useGraphLayoutDefaultStore((s) => s.userStyle);
  const autoText = activeOwn
    ? activeOwn.id === defaultOwn
      ? "Automatic"
      : `Automatic: ${activeOwn.name}`
    : automaticButtonText(style, defaultOwn ? "" as typeof defaultStyle : defaultStyle);
  const customText = rowsButtonText(layoutRows(sidecars, library));

  return (
    <div
      role="group"
      aria-label="Where the nodes' positions come from"
      data-testid="layout-switch"
      data-mode={auto ? "auto" : "custom"}
      data-style={style}
      style={{ display: "inline-flex", border: "1px solid var(--pnv-border)", borderRadius: 4, overflow: "hidden" }}
    >
      <div ref={autoMenu.rootRef} style={{ display: "inline-flex" }}>
        <Half
          halfRef={autoHalf}
          on={auto}
          word={autoText}
          wordTestId="layout-switch-automatic"
          wordTip={auto ? "Arranged automatically, in the style its menu shows" : "Switch to the automatic arrangement"}
          onWord={() => void switchLayoutMode(true)}
          menu={autoMenu}
          caretTestId="layout-automatic-menu-button"
          caretLabel="Automatic style and direction"
        />
      </div>
      <span aria-hidden="true" style={{ width: 1, background: "var(--pnv-border)" }} />
      <div ref={customMenu.rootRef} style={{ display: "inline-flex" }}>
        <Half
          halfRef={customHalf}
          on={!auto}
          word={customText}
          wordTestId="layout-switch-custom"
          wordTip={CUSTOM_TIP}
          onWord={() => void switchLayoutMode(false)}
          menu={customMenu}
          caretTestId="layout-custom-menu-button"
          caretLabel="Custom layouts, and rearranging, flipping and tidying them"
        />
      </div>
      <GraphMenuPanel menu={autoMenu} anchor={autoHalf} title="Automatic" role="dialog" data-testid="layout-automatic-menu" width={320}>
        {(close) => <AutomaticMenuBody close={close} />}
      </GraphMenuPanel>
      <GraphMenuPanel menu={customMenu} anchor={customHalf} title="Custom" role="dialog" data-testid="layout-custom-menu" width={340}>
        {(close) => <CustomMenuBody close={close} />}
      </GraphMenuPanel>
    </div>
  );
}

/** One half of the switch: its word, which switches, and its ▾, which opens its menu. */
function Half({
  halfRef,
  on,
  word,
  wordTestId,
  wordTip,
  onWord,
  menu,
  caretTestId,
  caretLabel,
}: {
  halfRef: React.MutableRefObject<HTMLDivElement | null>;
  on: boolean;
  word: string;
  wordTestId: string;
  wordTip: string;
  onWord: () => void;
  menu: GraphMenuState;
  caretTestId: string;
  caretLabel: string;
}) {
  const colours = on
    ? { background: "var(--pnv-primary-tint)", color: "var(--pnv-primary)" }
    : { background: "var(--pnv-surface)", color: "var(--pnv-text-body)" };
  const base = {
    fontSize: "var(--pnv-fs-11)",
    border: "none",
    cursor: "pointer",
    ...colours,
  } as const;
  return (
    <div ref={halfRef} style={{ display: "inline-flex", alignItems: "stretch" }}>
      <button
        data-testid={wordTestId}
        aria-pressed={on}
        data-tip={wordTip}
        onClick={onWord}
        style={{ ...base, padding: "3px 6px 3px 10px", fontWeight: on ? 600 : 400, whiteSpace: "nowrap" }}
      >
        {word}
      </button>
      {/* The thin divider before each ▾: two click areas, the word and the menu. */}
      <span aria-hidden="true" style={{ width: 1, margin: "4px 0", background: on ? "var(--pnv-primary)" : "var(--pnv-border-light)", opacity: 0.5 }} />
      <button
        ref={menu.buttonRef}
        data-testid={caretTestId}
        aria-haspopup="dialog"
        aria-expanded={menu.open}
        aria-label={caretLabel}
        data-tip={caretLabel}
        onClick={() => menu.setOpen((o) => !o)}
        style={{ ...base, padding: "3px 7px", fontWeight: menu.open ? 600 : 400 }}
      >
        {"▾"}
      </button>
    </div>
  );
}

function AutomaticMenuBody({ close }: { close: () => void }) {
  const filePath = useModelStore((s) => s.filePath);
  const style = useGraphSettings((s) => s.layoutStyle);
  const direction = useGraphSettings((s) => s.direction);
  const defaultStyle = useGraphLayoutDefaultStore((s) => s.style);
  const defaultUserStyle = useGraphLayoutDefaultStore((s) => s.userStyle);
  const developerMode = useUIStore((s) => s.developerMode);
  // #914: your own styles, and one saved with this model.
  const mine = useUserLayoutStylesStore((s) => s.styles);
  const modelStyle = useUserLayoutStylesStore((s) => s.modelStyle);
  const active = useUserLayoutStylesStore((s) => s.active);
  const [editing, setEditing] = useState<{ startWith: string | null } | null>(null);
  const withModel = modelStyle && modelStyle.filePath === filePath && !mine.some((m) => m.id === modelStyle.style.id) ? modelStyle.style : null;
  const showGraphTab = useShowGraphTabStore((s) => s.shown);
  const styles = listedLayoutStyles(developerMode, [style, defaultStyle], showGraphTab);
  const layered = style === "layered";
  return (
    <>
      <Group title="Style" note="This model only">
        {styles.map((s) => (
          <PickRow
            key={s.id}
            testId={`layout-style-option-${s.id}`}
            label={s.label}
            tag={s.id === defaultStyle ? "(default)" : undefined}
            hint={s.hint}
            developer={s.developer}
            picked={!active && s.id === style}
            onPick={() => void chooseAutomaticStyle(s.id)}
          />
        ))}
      </Group>
      {(mine.length > 0 || withModel) && (
        <Group title="My styles">
          {[...mine, ...(withModel ? [withModel] : [])].map((u) => (
            <PickRow
              key={u.id}
              testId={`layout-user-style-option-${u.id}`}
              label={u.name}
              tag={
                u === withModel
                  ? "(saved with this model)"
                  : u.id === defaultUserStyle
                    ? "(default)"
                    : modelStyle?.filePath === filePath && modelStyle?.style.id === u.id
                      ? "(saved with this model)"
                      : undefined
              }
              hint={`Your style, based on ${u.basedOn === "layered" ? "Standard" : u.basedOn === "radial" ? "Radial" : "Force"}`}
              picked={active?.id === u.id}
              onPick={() => void chooseUserStyle(u.id)}
            />
          ))}
        </Group>
      )}
      <Group>
        <ActionRow
          testId="layout-style-new"
          label="New automatic style…"
          hint="Your own recipe: Standard's settings, changed where you want"
          onClick={() => setEditing({ startWith: null })}
        />
        <ActionRow
          testId="layout-style-edit"
          label="Edit automatic styles…"
          hint="Change, rename or delete your styles"
          disabledReason={mine.length === 0 ? "You have no styles of your own yet" : null}
          onClick={() => setEditing({ startWith: active && mine.some((m) => m.id === active.id) ? active.id : mine[0]?.id ?? null })}
        />
      </Group>
      {editing && <AutomaticStyleDialog startWith={editing.startWith} onClose={() => setEditing(null)} />}
      <Group>
        <Choice
          label="Direction"
          hint={active ? `Set by your style "${active.name}"` : layered ? "Which way the Standard style runs" : "For the Standard style only"}
          htmlFor="graph-view-option-direction"
        >
          <select
            id="graph-view-option-direction"
            data-testid="graph-view-option-direction"
            value={active?.direction ?? direction}
            disabled={!layered || !filePath || !!active}
            onChange={(e) => void chooseDirection(e.target.value as GraphDirection)}
            style={selectStyle(layered && !active)}
          >
            <option value="TB">{"↓"} Top-down</option>
            <option value="BT">{"↑"} Bottom-up</option>
            <option value="LR">{"→"} Left-right</option>
            <option value="RL">{"←"} Right-left</option>
          </select>
        </Choice>
        <div style={{ padding: "4px 0" }}>
          <Button
            kind="link"
            data-testid="layout-default-style-link"
            onClick={() => {
              close();
              openSettings("appearance");
            }}
            style={{ fontSize: "var(--pnv-fs-12)" }}
          >
            Default style for every model…
          </Button>
          <div style={hintStyle}>In Settings ▸ Appearance ▸ How models are arranged</div>
        </div>
      </Group>
    </>
  );
}

type Naming = { mode: "new" | "showgraph"; nameFirst: boolean } | { mode: "rename"; name: string; current: string };

function CustomMenuBody({ close }: { close: () => void }) {
  const auto = useModelStore((s) => s.autoLayout);
  const sidecars = useModelStore((s) => s.sidecars);
  const [naming, setNaming] = useState<Naming | null>(null);
  const developerMode = useUIStore((s) => s.developerMode);
  const library = useLibraryLayoutStore((s) => s.info);
  const first = useFirstLayoutName();
  const rows = layoutRows(sidecars, library);
  const names = rows.map((r) => r.label);
  // In Custom, Tidy can say now whether it has anything to do; in Automatic
  // it switches to the custom layout first, and says then.
  const tidyWhy = auto ? null : tidyRefusal();
  const act = (action: Parameters<typeof runCustomAction>[0]) => {
    close();
    void runCustomAction(action);
  };
  return (
    <>
      {/* #985: a Library model opens in Automatic, so its Library layout is
          listed by name even when it is the only one. #991: it is only ever
          the shipped one, read only; the user's own are listed after it. */}
      {(rows.length >= 2 || library?.shipped === true) && (
        <Group title={library?.shipped ? "Custom layouts" : "Your custom layouts"}>
          {rows.map((r) =>
            r.library ? (
              <PickRow
                key="library"
                testId="custom-layout-option-library"
                label={r.label}
                hint={LIBRARY_TIP}
                picked={!auto && r.active}
                onPick={() => void showLibraryLayout()}
              />
            ) : (
              <PickRow
                key={r.key}
                testId={`custom-layout-option-${r.key}`}
                label={r.label}
                picked={!auto && r.active}
                onPick={() => void showCustomLayout(r.key)}
                after={
                  <span style={{ display: "flex", gap: 2, flexShrink: 0, paddingTop: 2 }}>
                    <Button
                      kind="small"
                      data-testid={`custom-layout-rename-${r.key}`}
                      data-tip={`Rename "${r.label}"`}
                      onClick={() => setNaming({ mode: "rename", name: r.key, current: r.label })}
                    >
                      Rename…
                    </Button>
                    {r.entry?.token !== "Default" && r.key !== "Default" && (
                      <Button
                        kind="small"
                        data-testid={`custom-layout-delete-${r.key}`}
                        data-tip={`Delete "${r.label}" (Undo brings it back)`}
                        onClick={() => void deleteCustomLayout(r.key)}
                      >
                        Delete…
                      </Button>
                    )}
                  </span>
                }
              />
            ),
          )}
        </Group>
      )}
      <Group>
        <ActionRow
          testId="custom-layout-new"
          label="New custom layout…"
          hint="Another layout of this model's nodes, starting where they are now"
          onClick={() => setNaming({ mode: "new", nameFirst: needsFirstNameFor(sidecars, library) })}
        />
        <ActionRow
          testId="custom-layout-from-show-graph"
          label="New custom layout from show_graph…"
          hint="Another layout, with every node where PsyNeuLink's show_graph places it"
          onClick={() => setNaming({ mode: "showgraph", nameFirst: needsFirstNameFor(sidecars, library) })}
        />
        {developerMode && library?.shipped && (
          <ActionRow
            testId="layout-save-library-layout"
            label="Save as this model's Library layout…"
            hint={`Developer: write this arrangement into ${library.file}, the layout PsyNeuView ships for this model; asks first`}
            developer
            disabledReason={library.canSave ? null : `Developer: ${library.reason}`}
            onClick={() => {
              close();
              void saveLibraryLayout(library.file!);
            }}
          />
        )}
      </Group>
      <Group title="Change this layout" note="Each asks first; Undo puts it back">
        <ActionRow
          testId="layout-reset"
          label="Rearrange from the automatic style…"
          hint="Every node where the automatic style puts it"
          onClick={() => act("rearrange")}
        />
        <ActionRow testId="graph-view-option-flip-y" label="↕ Flip up–down" hint="Mirror the graph top to bottom" onClick={() => act("flipY")} />
        <ActionRow testId="graph-view-option-flip-x" label="↔ Flip left–right" hint="Mirror the graph side to side" onClick={() => act("flipX")} />
        <ActionRow
          testId="layout-menu-tidy-io-rows"
          label="Tidy inputs and outputs"
          hint="Each composition's inputs on its bottom row, its outputs on its top row"
          disabledReason={tidyWhy}
          onClick={() => act("tidy")}
        />
      </Group>
      {naming && (
        <CustomLayoutNameDialog
          mode={naming.mode}
          current={naming.mode === "rename" ? naming.current : undefined}
          nameFirst={naming.mode !== "rename" && naming.nameFirst}
          firstDefault={first}
          taken={names}
          onCancel={() => setNaming(null)}
          onSubmit={(name, firstName) =>
            naming.mode === "rename"
              ? renameCustomLayout(naming.name, name)
              : naming.mode === "showgraph"
                ? makeShowGraphLayout(name, firstName)
                : makeCustomLayout(name, firstName)
          }
        />
      )}
    </>
  );
}
