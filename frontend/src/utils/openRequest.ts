/**
 * Asking the toolbar to open a model by its path (#722).
 *
 * The toolbar owns opening (`loadFromPath`: the unsaved-changes question,
 * the newest open winning, bundles). A dialog elsewhere — Versions ▸ Open
 * as a copy… — reaches it with this event, so an open from there is the
 * same open as File ▸ Open Recent.
 */

export const OPEN_PATH_EVENT = "psyneuview:open-path";

export function requestOpenPath(path: string): void {
  window.dispatchEvent(new CustomEvent<{ path: string }>(OPEN_PATH_EVENT, { detail: { path } }));
}
