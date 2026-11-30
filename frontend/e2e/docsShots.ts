/**
 * Where a spec's docs pictures go (#477).
 *
 * The tutorial and reference-model specs take the screenshots the docs show.
 * A plain test run must not rewrite the committed pictures: pixel noise alone
 * marks hundreds of them changed, and they end up in unrelated commits. So:
 *
 *   - by default, pictures go under frontend/test-results/docs-shots/<rel>
 *     (ignored by git, cleared at the start of every Playwright run);
 *   - with PNV_DOCS_SHOTS=1 they go to docs/<rel>, as the docs build expects.
 *     DOCS_SHOTS=1, the older name docs-shots-saving.spec.ts used, also counts.
 *
 * Every spec that writes into docs/ must go through docsShotsDir();
 * src/__tests__/docsShotsGuard.test.ts fails the build otherwise. Reading the
 * committed pictures or pages directly is fine; writing them isn't.
 */
import { fileURLToPath } from "url";
import path from "path";
import { mkdirSync } from "fs";

const FRONTEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO = path.resolve(FRONTEND, "..");

/** True only when the run was asked to retake the committed docs pictures. */
export const DOCS_SHOTS_ON = process.env.PNV_DOCS_SHOTS === "1" || process.env.DOCS_SHOTS === "1";

/** How to ask for a retake, for skip messages. */
export const DOCS_SHOTS_HINT = "set PNV_DOCS_SHOTS=1 to retake the docs pictures";

/**
 * The folder for the pictures that belong at docs/<rel>, created if missing.
 * `rel` is relative to docs/, e.g. "tutorials/assets/viewing".
 */
export function docsShotsDir(rel: string): string {
  if (path.isAbsolute(rel) || rel.split(/[\\/]/).includes("..")) {
    throw new Error(`docsShotsDir wants a path inside docs/, got ${rel}`);
  }
  const dir = DOCS_SHOTS_ON
    ? path.join(REPO, "docs", rel)
    : path.join(FRONTEND, "test-results", "docs-shots", rel);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * A `shot(name)` for one folder. It re-creates the folder on each call, since
 * Playwright clears test-results/ after the spec files are first loaded.
 */
export function docsShot(rel: string): (name: string) => string {
  return (name: string) => path.join(docsShotsDir(rel), name);
}
