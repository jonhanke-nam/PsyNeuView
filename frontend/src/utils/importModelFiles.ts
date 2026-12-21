/**
 * Importing a model file, from anywhere (#1068).
 *
 * Drag-and-drop was the only way to import a `.py` or `.pnlproject`, and it had
 * no UI affordance at all — so the feature was undiscoverable. That matters
 * more in a container deployment (#1063), where *Open from path…* browses the
 * **container's** filesystem and drag-and-drop becomes the primary way to bring
 * in a model of your own.
 *
 * The logic lives here rather than in the drop handler so the Open menu can
 * offer the same thing without a second implementation drifting from the first.
 */

import { useModelStore } from "@/stores/modelStore";
import { useLayoutStore } from "@/stores/layoutStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { appendModelView, modelLoadOptions, modelViewOptions } from "@/utils/showGraphLoadRequest";
import { guardOpen } from "@/utils/tutorialGuard";
import { beginModelOpen, mayShowOpened } from "@/utils/modelOpenSequence";
import { mayDiscard } from "@/utils/discardQuestion";

/** Extensions the importer understands — also the file picker's `accept`. */
export const IMPORTABLE_EXTENSIONS = [".py", ".pnlproject"] as const;

export const IMPORT_ACCEPT_ATTR = IMPORTABLE_EXTENSIONS.join(",");

// Module-level rather than per-caller: one drop gesture fires several times
// (overlay + parent + CodeMirror forwarding), and the menu path must not race
// a drop already in flight.
let importing = false;

/** True while an import is running, so callers can skip duplicate triggers. */
export function isImporting(): boolean {
  return importing;
}

async function importProject(file: File): Promise<void> {
  const store = useModelStore.getState();
  const notify = useNotificationStore.getState();
  const ticket = beginModelOpen(); // #386: the newest open wins
  try {
    const formData = new FormData();
    formData.append("file", file);
    appendModelView(formData); // #428
    const resp = await fetch("/api/model/import-project", {
      method: "POST",
      body: formData,
    });
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({ detail: resp.statusText }));
      notify.addNotification("error", `Project import failed: ${err.detail}`);
      return;
    }
    const data = await resp.json();
    if (!(await mayShowOpened(ticket, data.file_path))) return;
    store.setFilePath(data.file_path);
    store.setSource(data.source);
    store.markFreshOpen(); // #906: re-pick layout mode from the sidecar
    useLayoutStore.getState().showPanelsForOpen(); // #215: also when the same file is dropped again
    store.loadModelFromServer(data.model, data.layout);
    notify.addNotification(
      "success",
      `Imported project: ${data.projectName || file.name}`,
    );
  } catch (e) {
    notify.addNotification("error", `Project import failed: ${e}`);
  }
}

async function importPython(file: File): Promise<void> {
  const store = useModelStore.getState();
  const notify = useNotificationStore.getState();
  const ticket = beginModelOpen(); // #386: the newest open wins
  // Read here rather than sending a path: the browser has the contents, and
  // the server may be a different machine entirely.
  const source = await file.text();
  const fileName = file.name;

  try {
    const dirsResp = await fetch("/api/models/dirs");
    const dirsData = await dirsResp.json();
    const dir = dirsData.default_save_dir || "";
    let fullPath = `${dir}/${fileName}`;

    // A file of that name already in the models folder is written over, once
    // the user says so (#822): it may be another model, with their own work in
    // it. `base_source` has the server refuse (409) a file that differs.
    const write = (check: object) =>
      fetch("/api/model/save-source", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file_path: fullPath, source, ...check, ...modelViewOptions() }), // #431
      });
    let saveResp = await write({ base_source: source });
    if (saveResp.status === 409) {
      if (!window.confirm(`${fileName} is already in your models folder, and its code is different. Replace it with the file you are importing?`)) return;
      saveResp = await write({});
    }
    if (saveResp.status === 404) {
      // A new name: save-source only writes files that exist, so create it
      // with save-as (#227). The server answers 404 here, it does not throw.
      const createResp = await fetch("/api/models/save-as", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source, file_name: fileName }),
      });
      if (!createResp.ok) {
        const err = await createResp.json().catch(() => ({ detail: createResp.statusText }));
        notify.addNotification("error", `Import failed: ${err.detail}`);
        return;
      }
      const created = await createResp.json().catch(() => ({}));
      if (created.file_path) fullPath = created.file_path;
    } else if (!saveResp.ok) {
      const err = await saveResp.json().catch(() => ({ detail: saveResp.statusText }));
      notify.addNotification("error", `Import failed: ${err.detail}`);
      return;
    }

    // Load the file (handles star import conversion)
    const loadResp = await fetch("/api/model/load", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file_path: fullPath, ...modelLoadOptions(fullPath) }),
    });
    if (!loadResp.ok) {
      const err = await loadResp.json().catch(() => ({ detail: "Load failed" }));
      notify.addNotification("error", `Import failed: ${err.detail}`);
      return;
    }
    const data = await loadResp.json();
    if (!(await mayShowOpened(ticket, fullPath))) return;
    store.setFilePath(fullPath);
    store.setSource(data.source);
    store.markFreshOpen(); // #906: re-pick layout mode from the sidecar
    useLayoutStore.getState().showPanelsForOpen(); // #215: also when the same file is dropped again
    store.loadModelFromServer(
      data.model,
      data.layout,
      data.labels,
      data.bundle,
      data.sidecars,
    );
    if (data.starImportConverted) {
      // #605 B5: the Auto-converted line, with Undo, for a dropped file too.
      useModelStore.setState({ starImportConverted: true });
      notify.addNotification(
        "info",
        "Auto-converted: from psyneulink import * → import psyneulink as pnl",
      );
    }
    notify.addNotification("success", `Imported ${fileName}`);
  } catch (e) {
    notify.addNotification("error", `Import failed: ${e}`);
  }
}

/**
 * Import the first supported file in `files`.
 *
 * Prompts before discarding unsaved edits (#345). Returns true if an import was
 * attempted, false if there was nothing to do or the user backed out.
 *
 * `verb` only shapes the "unsupported file" message, so a drop says "Drop a …"
 * and the menu says "Choose a …".
 */
export async function importModelFiles(
  files: File[],
  verb: "drop" | "choose" = "choose",
): Promise<boolean> {
  if (importing) return false;

  const notify = useNotificationStore.getState();
  const projectFile = files.find((f) => f.name.endsWith(".pnlproject"));
  const pyFile = files.find((f) => f.name.endsWith(".py"));

  if (!projectFile && !pyFile) {
    const action = verb === "drop" ? "Drop" : "Choose";
    notify.addNotification(
      "warning",
      files.length > 0
        ? `"${files[0].name}" is not supported. ${action} a .py or .pnlproject file.`
        : `No file detected. ${action} a .py or .pnlproject file to load it.`,
    );
    return false;
  }

  // A walkthrough in progress gets a say first (#172). `importing` holds off the
  // repeat firings of one drop while the question is up.
  importing = true;
  const passes = await guardOpen({ kind: "file", name: (projectFile ?? pyFile)!.name });
  importing = false;
  if (!passes) return false;

  // Warn before discarding unsaved edits (#345)
  if (!mayDiscard("Import")) return false;

  importing = true;
  try {
    // A bundle carries its own layout and sidecars, so it wins when both are
    // present rather than importing the loose .py beside it.
    if (projectFile) {
      await importProject(projectFile);
    } else {
      await importPython(pyFile!);
    }
  } finally {
    importing = false;
  }
  return true;
}
