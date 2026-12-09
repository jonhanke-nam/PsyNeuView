/**
 * Open from path… with the system file picker (#641).
 *
 * In the Mac app, the native open panel through the pnvFile bridge
 * (utils/fileBridge.ts), filtered to model files; the panel itself takes a
 * typed path (press / or ⌘⇧G), and the panel's message says so. The bridge
 * gives back the file's real path, so the model opens where it is.
 *
 * In a browser, the system picker through the File System Access API where
 * the browser has it (Chrome, Edge), otherwise a file input. A browser never
 * tells the page where a picked file lives, so the file is imported (copied
 * into My Project Folder), the way Import model or project… does; to open a
 * file where it is, the dialog keeps its typed path and folder list.
 */

import { hasFileBridge, pickOpenPath } from "./fileBridge";

/** The model files Open from path… offers, without dots. */
export const MODEL_FILE_EXTENSIONS = ["py", "pnlproject"];

/** Shown inside the Mac's open panel. */
export const NATIVE_PANEL_MESSAGE =
  "Choose a .py model or .pnlproject bundle. To type a path instead, press / or ⌘⇧G.";

/** The Mac app's native open panel, filtered to model files: a path, or null if cancelled. */
export function pickModelPathNatively(): Promise<string | null> {
  return pickOpenPath({ extensions: MODEL_FILE_EXTENSIONS, message: NATIVE_PANEL_MESSAGE });
}

/** Whether Open from path… should use the Mac app's native panel. */
export const usesNativePanel = (): boolean => hasFileBridge();

type OpenFilePicker = (options?: unknown) => Promise<Array<{ getFile: () => Promise<File> }>>;

const openFilePicker = (): OpenFilePicker | null => {
  const f = typeof window !== "undefined" ? (window as any).showOpenFilePicker : undefined;
  return typeof f === "function" ? (f as OpenFilePicker) : null;
};

/** Whether this browser has the File System Access API's open picker. */
export const hasSystemFilePicker = (): boolean => openFilePicker() !== null;

/**
 * The browser's system file picker, filtered to model files: the chosen file,
 * or null when cancelled. Throws when the API is missing (callers check
 * `hasSystemFilePicker` and use a file input instead).
 */
export async function pickModelFileInBrowser(): Promise<File | null> {
  const picker = openFilePicker();
  if (!picker) throw new Error("This browser has no system file picker");
  try {
    const [handle] = await picker({
      multiple: false,
      excludeAcceptAllOption: false,
      types: [
        {
          description: "PsyNeuLink models",
          accept: { "text/x-python": [".py"], "application/octet-stream": [".pnlproject"] },
        },
      ],
    });
    return handle ? await handle.getFile() : null;
  } catch (e: any) {
    if (e?.name === "AbortError") return null; // the person cancelled
    throw e;
  }
}
