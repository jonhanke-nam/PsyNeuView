/**
 * File ▸ Versions… (#722): the model's checkpoints, newest first, and what
 * each would change.
 *
 * Each row: when ("3:42 PM, 12 min ago"), why ("Before save", "While
 * editing", a name for a saved version), whether the code built, and the
 * size of the change from the version before. Selecting one shows a diff
 * against the code in the editor, in the rows the other compare dialogs use
 * (LineDiffView). For the selected version:
 *
 *  - **Restore** puts its code in the editor, and its layout and element
 *    names beside the model (its trained weights too, with "Also restore
 *    trained weights", off by default). What you had is kept first (a
 *    checkpoint, and a step in History), so one ⌘Z takes the whole restore
 *    back. The code is written only by Save, or by autosave when it is on.
 *  - **Open as a copy…** writes it as a new file beside the model, with its
 *    layout and element names, and opens that.
 *  - **Rename…** names it (a named version is never pruned), **Delete…**
 *    removes it, each confirmed in place.
 *
 * Checkpoints are never written into the project folder. Closes the shared
 * ways (#1289): ×, Escape, a click outside, and Close.
 */

import { useEffect, useMemo, useRef, useState } from "react";

import { useCheckpointsStore, reasonLabel, type Checkpoint } from "@/stores/checkpointsStore";
import { useEditLockStore } from "@/stores/editLockStore";
import { useModelStore } from "@/stores/modelStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { isProtected, usePnlSourceStore } from "@/stores/pnlSourceStore";
import {
  changeLabel,
  checkpointTime,
  checkpointWhen,
  deleteCheckpoint,
  getCheckpoint,
  keptSidecars,
  listCheckpoints,
  openCheckpointAsCopy,
  renameCheckpoint,
  restoreCheckpoint,
} from "@/utils/checkpoints";
import { SPLIT_MIN_WIDTH, useWindowWidth } from "@/utils/diskSource";
import { collapseUnchanged, countChanges, describeChanges, diffLines } from "@/utils/lineDiff";
import { requestOpenPath } from "@/utils/openRequest";
import { Button } from "./Button";
import { DialogHeader } from "./dialog/DialogHeader";
import { useDismiss } from "./dialog/useDismiss";
import { LineDiffView, MONO } from "./LineDiffView";

/** Drawn by App; renders nothing until File ▸ Versions… opens it. */
export function VersionsPanel() {
  const open = useCheckpointsStore((s) => s.versionsOpen);
  const filePath = useModelStore((s) => s.filePath);
  if (!open || !filePath) return null;
  return <Versions filePath={filePath} />;
}

type Pending = { kind: "rename"; name: string } | { kind: "delete" } | null;

function Versions({ filePath }: { filePath: string }) {
  const close = useCheckpointsStore((s) => s.closeVersions);
  const enabled = useCheckpointsStore((s) => s.enabled);
  const update = useCheckpointsStore((s) => s.update);
  const revision = useCheckpointsStore((s) => s.revision);
  const initial = useCheckpointsStore((s) => s.versionsSelect);
  const source = useModelStore((s) => s.source);
  const viewOnly = useEditLockStore((s) => s.mode === "viewOnly");
  const pnlProtected = usePnlSourceStore((s) => isProtected(s.status));
  const addNotification = useNotificationStore((s) => s.addNotification);
  const narrow = useWindowWidth() < SPLIT_MIN_WIDTH;

  const [list, setList] = useState<Checkpoint[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(initial);
  const [text, setText] = useState<{ id: string; source: string } | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  // "Also restore trained weights" (#722, owner decision 1): off by default,
  // and off again for each version picked.
  const [withWeights, setWithWeights] = useState(false);
  const renameRef = useRef<HTMLInputElement | null>(null);

  useDismiss(true, () => {
    if (pending) setPending(null);
    else if (!busy) close();
  });

  useEffect(() => {
    let cancelled = false;
    listCheckpoints(filePath)
      .then((r) => {
        if (cancelled) return;
        setList(r.checkpoints);
        setListError(null);
        setSelected((cur) => (cur && r.checkpoints.some((c) => c.id === cur) ? cur : r.checkpoints[0]?.id ?? null));
      })
      .catch((e) => !cancelled && setListError(String(e instanceof Error ? e.message : e)));
    return () => {
      cancelled = true;
    };
  }, [filePath, revision]);

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    getCheckpoint(filePath, selected)
      .then((c) => !cancelled && setText({ id: c.id, source: c.source }))
      .catch(() => !cancelled && setText(null));
    return () => {
      cancelled = true;
    };
  }, [filePath, selected]);

  useEffect(() => {
    if (pending?.kind === "rename") renameRef.current?.focus();
  }, [pending?.kind]);

  const current = list?.find((c) => c.id === selected) ?? null;
  const loadedText = text && text.id === selected ? text.source : null;
  const diff = useMemo(() => (loadedText === null ? null : diffLines(loadedText, source)), [loadedText, source]);
  const counts = diff ? countChanges(diff) : null;
  const rows = useMemo(() => (diff ? collapseUnchanged(diff) : []), [diff]);
  const same = counts !== null && counts.added + counts.removed === 0;
  const restoreBlock = viewOnly
    ? "The model is locked (view only); unlock it to restore a version."
    : pnlProtected
    ? "This PsyNeuLink file can't be edited here."
    : same
    ? "The editor already has this version's code."
    : null;
  const fileName = filePath.split("/").pop() || filePath;

  const act = async (what: () => Promise<void>) => {
    setBusy(true);
    try {
      await what();
    } catch (e) {
      addNotification("error", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const onRestore = () =>
    act(async () => {
      if (!current) return;
      const kept = keptSidecars(current);
      if (await restoreCheckpoint(filePath, current, { weights: withWeights && kept.weights })) {
        close();
        const also = [kept.layout && "its layout", kept.names && "element names", withWeights && kept.weights && "trained weights"]
          .filter(Boolean)
          .join(", ");
        addNotification(
          "success",
          `Restored the version from ${checkpointTime(current.at)}${also ? `, with ${also}` : ""}. Undo puts back what you had; Save writes the code to the file.`,
          6000,
        );
      }
    });

  const onCopy = () =>
    act(async () => {
      if (!current) return;
      const path = await openCheckpointAsCopy(filePath, current.id, withWeights && keptSidecars(current).weights);
      close();
      addNotification("success", `Wrote ${path.split("/").pop()} beside the model, and opened it.`, 6000);
      requestOpenPath(path);
    });

  const onRename = () =>
    act(async () => {
      if (!current || pending?.kind !== "rename") return;
      await renameCheckpoint(filePath, current.id, pending.name.trim() || null);
      setPending(null);
    });

  const onDelete = () =>
    act(async () => {
      if (!current) return;
      await deleteCheckpoint(filePath, current.id);
      setPending(null);
      setSelected(null);
    });

  return (
    <div
      data-testid="versions-backdrop"
      style={{
        position: "fixed", inset: 0, zIndex: 9000, display: "flex",
        alignItems: "center", justifyContent: "center", background: "var(--pnv-scrim)",
      }}
      onClick={() => !busy && close()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="versions-title"
        data-testid="versions-panel"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(1200px, 94%)", height: "min(780px, 88%)", display: "flex", flexDirection: "column",
          background: "var(--pnv-surface)", borderRadius: 8, boxShadow: "var(--pnv-shadow-dialog)", overflow: "hidden",
        }}
      >
        <DialogHeader title="Versions" titleId="versions-title" onClose={close}>
          <span style={{ fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-muted)", fontFamily: MONO }} data-tip={filePath}>
            {fileName}
          </span>
        </DialogHeader>

        {!enabled && (
          <div
            data-testid="versions-off"
            style={{
              display: "flex", alignItems: "center", gap: 12, padding: "8px 16px",
              background: "var(--pnv-primary-tint)", borderBottom: "1px solid var(--pnv-primary-tint-border)",
              fontSize: "var(--pnv-fs-13)",
            }}
          >
            <span style={{ flex: 1 }}>
              Automatic versions are off: only versions you save by name are kept. PsyNeuView keeps them for you,
              never in your project folder.
            </span>
            <Button
              kind="small"
              data-testid="versions-turn-on"
              data-tip="Keep a version every few minutes while you edit, and before anything replaces the file (Settings ▸ General ▸ Model files ▸ Versions)"
              onClick={() => void update({ enabled: true, asked: true }).catch((e) => addNotification("error", String(e)))}
            >
              Turn on automatic versions
            </Button>
          </div>
        )}

        <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
          <div
            data-testid="versions-list"
            role="listbox"
            aria-label="Versions, newest first"
            style={{ width: narrow ? 240 : 320, flexShrink: 0, overflowY: "auto", borderRight: "1px solid var(--pnv-border-faint)" }}
          >
            {listError && <div style={{ padding: 12, color: "var(--pnv-danger)", fontSize: "var(--pnv-fs-12)" }}>Couldn't read the versions: {listError}</div>}
            {list === null && !listError && <div style={{ padding: 12, color: "var(--pnv-text-muted)", fontSize: "var(--pnv-fs-12)" }}>Reading the versions…</div>}
            {list?.length === 0 && (
              <div data-testid="versions-empty" style={{ padding: 12, color: "var(--pnv-text-muted)", fontSize: "var(--pnv-fs-12)", lineHeight: 1.5 }}>
                No versions of this model yet. {enabled
                  ? "One is kept every few minutes while you edit, and before anything replaces the file."
                  : "File ▸ Save a version… keeps one by name."}
              </div>
            )}
            {list?.map((c) => (
              <VersionRow key={c.id} c={c} selected={c.id === selected} onSelect={() => { setSelected(c.id); setPending(null); setWithWeights(false); }} />
            ))}
          </div>

          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
            {current ? (
              <>
                <div data-testid="versions-summary" style={{ padding: "10px 16px", borderBottom: "1px solid var(--pnv-border-faint)", fontSize: "var(--pnv-fs-14)", fontWeight: 600 }}>
                  {counts === null ? (
                    <span style={{ fontWeight: 400, color: "var(--pnv-text-muted)" }}>Reading this version…</span>
                  ) : same ? (
                    <span>The editor has this version's code.</span>
                  ) : (
                    <>
                      <span>{describeChanges(counts)}</span>
                      <span style={{ fontWeight: 400, fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-muted)", marginLeft: 8 }}>
                        in the editor, compared with this version
                      </span>
                    </>
                  )}
                </div>
                {counts && !same && (
                  <div data-testid="versions-diff" style={{ flex: 1, overflow: "auto", fontFamily: MONO, fontSize: "var(--pnv-fs-12_5)" }}>
                    <div
                      style={{
                        display: "flex", position: "sticky", top: 0, zIndex: 1, background: "var(--pnv-surface-muted)",
                        borderBottom: "1px solid var(--pnv-border-faint)", fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-muted)",
                      }}
                    >
                      {narrow ? (
                        <span style={{ padding: "4px 16px" }}>− this version  + in the editor</span>
                      ) : (
                        <>
                          <span style={{ flex: "1 1 0", padding: "4px 10px" }}>This version, {checkpointTime(current.at)}</span>
                          <span style={{ flex: "1 1 0", padding: "4px 10px" }}>In the editor</span>
                        </>
                      )}
                    </div>
                    <div style={{ padding: "4px 0 8px" }}>
                      <LineDiffView rows={rows} layout={narrow ? "unified" : "split"} />
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div style={{ padding: 16, color: "var(--pnv-text-muted)", fontSize: "var(--pnv-fs-13)" }}>
                {list && list.length > 0 ? "Select a version to compare it with the code in the editor." : ""}
              </div>
            )}
          </div>
        </div>

        <div
          style={{
            display: "flex", alignItems: "center", gap: 8, padding: "10px 16px",
            borderTop: "1px solid var(--pnv-border-faint)", minHeight: 48, boxSizing: "border-box",
          }}
        >
          {current && pending?.kind === "rename" ? (
            <>
              <label style={{ fontSize: "var(--pnv-fs-13)", display: "flex", alignItems: "center", gap: 6 }}>
                Name
                <input
                  ref={renameRef}
                  data-testid="versions-rename-input"
                  value={pending.name}
                  maxLength={120}
                  placeholder="before adding learning"
                  onChange={(e) => setPending({ kind: "rename", name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void onRename();
                  }}
                  style={{ width: 280, fontSize: "var(--pnv-fs-13)", padding: "3px 6px", minHeight: 24, boxSizing: "border-box" }}
                />
              </label>
              <Button kind="primary" disabled={busy} data-testid="versions-rename-save" data-tip="Keep this name; a named version is never removed automatically" onClick={() => void onRename()}>
                Save name
              </Button>
              <Button kind="secondary" disabled={busy} data-testid="versions-rename-cancel" data-tip="Keep the name as it was" onClick={() => setPending(null)}>
                Cancel
              </Button>
            </>
          ) : current && pending?.kind === "delete" ? (
            <>
              <span style={{ fontSize: "var(--pnv-fs-13)" }}>
                Delete the version from {checkpointTime(current.at)}? This can't be undone.
              </span>
              <Button kind="danger" disabled={busy} data-testid="versions-delete-confirm" data-tip="Remove this version from PsyNeuView's store; your model's file is not touched" onClick={() => void onDelete()}>
                Delete
              </Button>
              <Button kind="secondary" disabled={busy} data-testid="versions-delete-cancel" data-tip="Keep this version" onClick={() => setPending(null)}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Button
                kind="primary"
                disabled={!current || busy || !!restoreBlock || counts === null}
                data-testid="versions-restore"
                data-tip={
                  restoreBlock ??
                  "Put this version's code in the editor and its layout beside the model. What you have is kept first, and Undo brings it back; Save writes the code to the file."
                }
                onClick={() => void onRestore()}
              >
                Restore
              </Button>
              <Button
                kind="secondary"
                disabled={!current || busy}
                data-testid="versions-open-copy"
                data-tip="Write this version as a new file beside the model, with its layout, and open it"
                onClick={() => void onCopy()}
              >
                Open as a copy…
              </Button>
              <Button
                kind="secondary"
                disabled={!current || busy}
                data-testid="versions-rename"
                data-tip="Name this version; a named version is never removed automatically"
                onClick={() => current && setPending({ kind: "rename", name: current.name ?? "" })}
              >
                Rename…
              </Button>
              <Button
                kind="secondary"
                disabled={!current || busy}
                data-testid="versions-delete"
                data-tip="Remove this version from PsyNeuView's store"
                onClick={() => setPending({ kind: "delete" })}
              >
                Delete…
              </Button>
            </>
          )}
          <span style={{ flex: 1 }} />
          {current && !pending && keptSidecars(current).weights && (
            <label
              data-testid="versions-weights"
              data-tip="Also put back the trained weights this version kept (Restore and Open as a copy). Off, the weights you have now stay."
              style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "var(--pnv-fs-12)", minHeight: 24, cursor: "pointer" }}
            >
              <input
                type="checkbox"
                data-testid="versions-weights-checkbox"
                checked={withWeights}
                onChange={(e) => setWithWeights(e.target.checked)}
              />
              Also restore trained weights
            </label>
          )}
          <Button kind="secondary" isDefault data-testid="versions-close" data-tip="Close Versions" onClick={close}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}

function VersionRow({ c, selected, onSelect }: { c: Checkpoint; selected: boolean; onSelect: () => void }) {
  const change = changeLabel(c);
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      data-testid="versions-row"
      data-reason={c.reason}
      data-tip={`${reasonLabel(c)}${c.name ? ` · "${c.name}"` : ""}${c.built === false ? " · the code didn't build" : ""}${change ? ` · ${change} lines from the version before` : ""}`}
      onClick={onSelect}
      style={{
        display: "block", width: "100%", textAlign: "left", minHeight: 44, padding: "6px 12px",
        border: "none", borderBottom: "1px solid var(--pnv-border-faint)", cursor: "pointer",
        background: selected ? "var(--pnv-primary-tint)" : "transparent", color: "var(--pnv-text)",
        boxShadow: selected ? "inset 3px 0 0 var(--pnv-primary)" : "none",
      }}
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: 6, fontSize: "var(--pnv-fs-13)" }}>
        <span style={{ fontWeight: 600 }} data-testid="versions-row-when">{checkpointWhen(c.at)}</span>
        <span style={{ flex: 1 }} />
        {change && (
          <span style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-muted)", fontFamily: MONO }}>{change}</span>
        )}
      </div>
      {c.name && (
        <div data-testid="versions-row-name" style={{ fontSize: "var(--pnv-fs-13)", fontWeight: 500, marginTop: 1 }}>
          {c.name}
        </div>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-muted)", marginTop: 1 }}>
        <span data-testid="versions-row-reason">{reasonLabel(c)}</span>
        {c.built === false && (
          <span
            data-testid="versions-row-unbuilt"
            style={{
              fontSize: "var(--pnv-fs-11)", padding: "0 5px", borderRadius: 3,
              color: "var(--pnv-warning-text-on-tint)", background: "var(--pnv-warning-tint)", border: "1px solid var(--pnv-warning-border)",
            }}
          >
            didn't build
          </span>
        )}
      </div>
    </button>
  );
}
