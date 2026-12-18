/**
 * A port's name in an expanded node's port list, renamed in place by
 * double-clicking it (#828), as the Inspector renames it (#198): the same
 * checks and the same write to the code, one Undo step.
 *
 * The double-click itself is caught by the node (MechanismNode's
 * onDoubleClickCapture, which React Flow's pane would otherwise swallow), and
 * finds the name by its `data-port-rename`; the node then opens this one's field.
 *
 * #867: on a read-only model the name says why it can't be renamed, on hover,
 * and a double-click says so briefly with Save a copy as… (utils/readOnlyRename).
 */

import { useEffect, useRef, useState } from "react";
import { renamePort, type RenamablePortKind } from "@/utils/nodeActions";
import { READ_ONLY_PORT_RENAME_TIP, sayReadOnlyRename } from "@/utils/readOnlyRename";

export const PORT_RENAME_TIP = "Double-click to rename this port";

/** What the node marks a renamable port name with, to find it from a double-click. */
export const portRenameKey = (kind: RenamablePortKind, name: string) => `${kind}:${name}`;

export function PortNameOnNode({
  varName,
  kind,
  name,
  names,
  canRename,
  readOnly = false,
  editing,
  onDone,
}: {
  varName: string;
  kind: RenamablePortKind;
  name: string;
  /** That kind's ports on the node, in order (the route rewrites the whole list). */
  names: string[];
  /** False when the model is read only or the node isn't written in the code. */
  canRename: boolean;
  /** #867: the model is read only, so the name says why it can't be renamed. */
  readOnly?: boolean;
  editing: boolean;
  onDone: () => void;
}) {
  const [draft, setDraft] = useState(name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) return;
    setDraft(name);
    setError(null);
    // Select the name, so typing replaces it.
    requestAnimationFrame(() => input.current?.select());
  }, [editing, name]);

  // #867: a double-click on a read-only model's port name says why, then is done.
  const blocked = !canRename && readOnly;
  useEffect(() => {
    if (!editing || !blocked) return;
    sayReadOnlyRename(READ_ONLY_PORT_RENAME_TIP);
    onDone();
  }, [editing, blocked, onDone]);

  const close = () => {
    setError(null);
    onDone();
  };

  const commit = async () => {
    const trimmed = draft.trim();
    if (!trimmed || trimmed === name) return close();
    setBusy(true);
    const err = await renamePort(varName, kind, names, name, trimmed);
    setBusy(false);
    if (err) {
      // Kept open, so another name can be tried; Escape puts it back.
      setError(err);
      requestAnimationFrame(() => input.current?.focus());
      return;
    }
    close();
  };

  if (editing && canRename) {
    return (
      <span data-port-rename={portRenameKey(kind, name)} style={{ display: "inline-block", position: "relative" }}>
        <input
          ref={input}
          className="nodrag nopan nowheel"
          data-testid="node-port-name-input"
          aria-label={`New name for ${kind} port ${name}`}
          aria-invalid={error ? true : undefined}
          value={draft}
          disabled={busy}
          onChange={(e) => { setDraft(e.target.value); setError(null); }}
          // Keys typed here are the name's, not the graph's shortcuts.
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") void commit();
            if (e.key === "Escape") close();
          }}
          // Clicking away keeps a good name, as the Inspector does; after a
          // refused one it puts the old name back.
          onBlur={() => { if (!busy) { if (error) close(); else void commit(); } }}
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            fontFamily: "var(--pnv-font-mono)",
            fontSize: 9,
            width: Math.max(60, draft.length * 6 + 12),
            padding: "0 3px",
            border: `1px solid ${error ? "var(--pnv-danger)" : "var(--pnv-primary)"}`,
            borderRadius: 3,
            background: "var(--pnv-surface)",
            color: "var(--pnv-text-body)",
          }}
        />
        {error && (
          <span
            role="alert"
            data-testid="node-port-name-error"
            style={{
              position: "absolute",
              top: "100%",
              left: 0,
              zIndex: 20,
              marginTop: 2,
              width: 180,
              whiteSpace: "normal",
              fontFamily: "inherit",
              fontSize: 9,
              padding: "3px 5px",
              borderRadius: 3,
              background: "var(--pnv-surface)",
              border: "1px solid var(--pnv-danger)",
              color: "var(--pnv-danger)",
            }}
          >
            {error}
          </span>
        )}
      </span>
    );
  }

  return (
    <span
      data-testid="node-port-name"
      data-port-kind={kind}
      data-port-name={name}
      // #867: a read-only one is marked too, so a double-click says why rather than folding the node.
      data-port-rename={canRename || blocked ? portRenameKey(kind, name) : undefined}
      data-tip={canRename ? PORT_RENAME_TIP : blocked ? READ_ONLY_PORT_RENAME_TIP : undefined}
      data-rename-blocked={blocked ? "read-only" : undefined}
      className={canRename ? "pnv-port-rename" : undefined}
    >
      {name}
    </span>
  );
}
