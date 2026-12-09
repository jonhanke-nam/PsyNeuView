/**
 * A model error's full traceback, as the backend keeps it (#633;
 * backend/app/services/error_details.py). Every frame is marked by whose code
 * it is, so a reader can tell a PsyNeuView fault from a PsyNeuLink one.
 */

export type FrameOwner = "psyneuview" | "psyneulink" | "model" | "python" | "library" | "other";

export interface ErrorFrame {
  owner: FrameOwner;
  file: string;
  line: number | null;
  function: string;
  code: string;
}

export interface ErrorDetails {
  id?: string;
  type: string;
  message: string;
  frames: ErrorFrame[];
  chain?: (Omit<ErrorDetails, "chain" | "text"> & { link?: "cause" | "context" })[];
  /** The innermost frame's owner: whose code raised it. */
  raisedIn: FrameOwner | null;
  where: { file: string; line: number | null } | null;
  task?: string | null;
  model?: string | null;
  /** What ran it, when fetched by id. */
  versions?: { psyneuview?: string | null; psyneulink?: string | null; psyneulinkCommit?: string | null };
  /** Python's own layout, each frame tagged ("[PsyNeuLink] File …"). */
  text: string;
}

export const OWNER_LABEL: Record<FrameOwner, string> = {
  psyneuview: "PsyNeuView",
  psyneulink: "PsyNeuLink",
  model: "Your model",
  python: "Python",
  library: "Library",
  other: "Other",
};

/** The header a run or learn error reply names its traceback in. */
export const ERROR_ID_HEADER = "X-PsyNeuView-Error-Id";

/** One kept error, by id; null when the server no longer has it. */
export async function fetchErrorDetails(id: string): Promise<ErrorDetails | null> {
  try {
    const r = await fetch(`/api/errors/${encodeURIComponent(id)}`);
    return r.ok ? ((await r.json()) as ErrorDetails) : null;
  } catch {
    return null;
  }
}

/** A sentence saying where the fault is, for the top of the details. */
export function raisedInSentence(d: Pick<ErrorDetails, "raisedIn" | "where">): string {
  const where = d.where?.line ? ` Your model's line ${d.where.line} (${d.where.file}) led to it.` : "";
  switch (d.raisedIn) {
    case "psyneulink":
      return `Raised inside PsyNeuLink.${where}`;
    case "psyneuview":
      return `Raised inside PsyNeuView.${where}`;
    case "model":
      return `Raised by your model${d.where?.line ? `, line ${d.where.line}` : ""}.`;
    case "python":
    case "library":
      return `Raised inside ${d.raisedIn === "python" ? "Python" : "a library"}.${where}`;
    default:
      return where.trim();
  }
}

/** What Copy puts on the clipboard: the traceback, with what ran it. */
export function copyText(d: ErrorDetails, versions = d.versions): string {
  const head = [
    versions?.psyneuview ? `PsyNeuView ${versions.psyneuview}` : null,
    versions?.psyneulink ? `PsyNeuLink ${versions.psyneulink}` : null,
    d.model ? `Model: ${d.model}${d.where?.line ? `, line ${d.where.line}` : ""}` : null,
  ].filter(Boolean);
  return [...(head.length ? [head.join(" · "), ""] : []), d.text].join("\n");
}
