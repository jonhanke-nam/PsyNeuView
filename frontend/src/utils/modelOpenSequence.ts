/**
 * The newest model open wins (#386).
 *
 * Opening a model is a request to the server and a wait for its answer. Ask for
 * one model, then another before the first has arrived, and both answers come
 * back. Whichever lands last used to be shown, so a slow first model (Cohen &
 * Huston 1994 takes a second and a half to build) could replace the one chosen
 * after it, or the second could be ignored. The server builds one model at a
 * time, but its queue does not promise to keep the order the requests came in.
 *
 * Every way of opening a model takes a ticket before it asks, and applies the
 * answer only while its ticket is still the newest. An older answer that turns
 * up late is dropped without a word: the person has moved on.
 *
 * The model on screen can be typed in until the answer arrives, so whether its
 * unsaved code may go is asked twice (#822): before the open, in `mayDiscard`,
 * and when the answer is here, about what was typed since, in `mayShowOpened`.
 * Every way of opening a model asks both.
 */

import { useFailedOpenStore } from "@/stores/failedOpenStore";
import { useModelStore } from "@/stores/modelStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { useStatusStore } from "@/stores/statusStore";
import { record } from "@/utils/activityLog";
import { turnsDone } from "@/utils/editQueue";
import { rebuildGraph } from "@/utils/graphView";
import { discardIsApproved } from "@/utils/tutorialGuard";
import { t } from "@/i18n/language";

let newest = 0;

/** The model on screen when the newest open was asked for. Its unsaved code has been asked about. */
let left: { filePath: string | null; source: string; savedSource: string | null } | null = null;

/** Ask before unsaved code goes (#345). True when there is none, or it may go. */
export function mayDiscard(then = "Load"): boolean {
  const { filePath, source, savedSource } = useModelStore.getState();
  if (!filePath || source === savedSource) return true;
  // Already answered: the learner chose not to save these (#172).
  if (discardIsApproved()) return true;
  return window.confirm(`You have unsaved changes that will be lost. ${then} anyway?`);
}

/** Take a ticket for an open that is about to ask the server for a model. */
export function beginModelOpen(): number {
  newest += 1;
  const { filePath, source, savedSource } = useModelStore.getState();
  left = { filePath, source, savedSource };
  // A new open answers the last failed one (#401): its banner goes.
  useFailedOpenStore.getState().clear();
  return newest;
}

/** Whether this open is still the newest one asked for. */
export function isNewestModelOpen(ticket: number): boolean {
  return ticket === newest;
}

/**
 * Whether the model that has arrived may take the place of the one on screen
 * (#822). Not when a newer open was asked for, nor when the user keeps what
 * they typed while this one was on its way. A save that is still out is let
 * finish first: what it writes isn't lost.
 *
 * `path` is the file that arrived. When it is the one on screen and has been
 * saved or edited since it was asked for, what arrived is older than that: the
 * file is read again instead.
 *
 * `ask: false` is for a tutorial replacing its own copy, which is never asked about.
 */
export async function mayShowOpened(ticket: number, path: string, { ask = true }: { ask?: boolean } = {}): Promise<boolean> {
  const typedSince = () => {
    const { filePath, source, savedSource } = useModelStore.getState();
    return !!filePath && source !== savedSource && !(filePath === left?.filePath && source === left.source);
  };
  if (!isNewestModelOpen(ticket)) return false;
  if (ask && (typedSince() || useModelStore.getState().filePath === path)) await turnsDone("Opening a model");
  if (!isNewestModelOpen(ticket)) return false;
  const name = baseName(path);
  const shown = baseName(shownModelPath() ?? "");
  if (
    ask &&
    typedSince() &&
    !window.confirm(
      `You changed ${shown} while ${name === shown ? "it" : name} was opening, and those changes aren't saved. They will be lost. Open ${name === shown ? "it again" : name} anyway?`,
    )
  ) {
    useNotificationStore.getState().addNotification("info", `${name} wasn't opened${name === shown ? " again" : ""}. Your changes are still in the editor.`);
    return false;
  }
  const now = useModelStore.getState();
  if (now.filePath === path && left?.filePath === path && now.savedSource !== left.savedSource && now.source === now.savedSource) {
    void rebuildGraph();
    return false;
  }
  return true;
}

/**
 * An error for an open that failed, saying which model is still open (#386).
 * Nothing new was opened, so the model on screen is still the current one, and
 * the error says so rather than leaving it to be guessed.
 */
export function withStillShowing(message: string): string {
  const shown = shownModelPath();
  const trimmed = message.replace(/[.\s]+$/, "");
  if (!shown) return trimmed;
  const name = shown.split("/").filter(Boolean).pop() || shown;
  return `${trimmed}. Nothing new was opened: ${name} is still the open model.`;
}

/** The path of the model on screen: a bundle's own path for a bundle. */
function shownModelPath(): string | null {
  const { filePath, bundleOrigin } = useModelStore.getState();
  return bundleOrigin || filePath || null;
}

/** The last part of a path. */
export function baseName(p: string): string {
  return p.split("/").filter(Boolean).pop() || p;
}

/**
 * An open that failed outright, marked over the graph (#401): "Couldn't open
 * X: reason. Still showing Y.", with Try again and Dismiss. The model on
 * screen and its title stay as they are: nothing new was opened. The words
 * also go in the activity log, as a message shown to the user does.
 */
export function reportFailedOpen(attempted: string, reason: unknown, retry: () => void, errorId?: string | null): void {
  const why = String(reason).replace(/[.\s]+$/, "") || "unknown error";
  record("notification", withStillShowing(`Couldn't open ${attempted}: ${why}`), { type: "error" });
  useFailedOpenStore.getState().setFailed({ attempted, reason: why, shownPath: shownModelPath(), retry, errorId: errorId ?? null });
}

/**
 * Cancel the model being opened (#509): the status bar's Cancel on a slow
 * open. Its answer, whenever it comes, is dropped (the open is no longer the
 * newest), the status goes, and the server is asked to stop the build, so the
 * model runner is free for the next open rather than finishing this one.
 * Nothing new was opened, and the notice says which model is still open.
 */
export async function cancelModelOpen(): Promise<void> {
  beginModelOpen();
  useStatusStore.getState().clearStatus();
  useNotificationStore.getState().addNotification("info", withStillShowing(t("Opening canceled")));
  try {
    await fetch("/api/model/cancel-open", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
  } catch {
    // The open's answer is already dropped; at worst the build runs to its end.
  }
}
