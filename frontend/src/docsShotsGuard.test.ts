/**
 * A test run never rewrites the committed docs pictures (#477).
 *
 * The tutorial and reference-model specs take the screenshots the docs show.
 * They used to write them straight into docs/, so every local run marked
 * hundreds of pictures changed and they slipped into unrelated commits. Now
 * every spec gets its picture folder from e2e/docsShots.ts, which writes into
 * docs/ only when PNV_DOCS_SHOTS=1.
 *
 * This is a source check, like dialogInventory.test.ts: it reads every file
 * under e2e/ and fails if one names a path inside docs/ itself, rather than
 * going through docsShotsDir() / docsShot(). A few files only READ from docs/
 * (a page, an inventory, a baseline); they are listed below with the reason,
 * and the list may not go stale.
 */
import { readFileSync, readdirSync, statSync } from "fs";
import path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";

const FRONTEND = path.resolve(import.meta.dirname, "..");
const E2E = path.join(FRONTEND, "e2e");
const HELPER = "docsShots.ts";

/**
 * Files that name docs/ only to read from it (or, opt-in, to write a
 * non-picture): the exact docs path each may name, and why. Any other docs
 * path in the same file still fails.
 */
const READS_ONLY: Record<string, { allowed: string[]; why: string }> = {
  "settings-search.spec.ts": {
    allowed: ['"../../docs/settings-inventory.yaml"'],
    why: "reads the settings inventory",
  },
  "perf-smoke.spec.ts": {
    allowed: ['"docs", "testing-coverage"'],
    why: "reads the committed perf baseline",
  },
  "_measure-perf-baseline.spec.ts": {
    allowed: ['"docs", "testing-coverage"', '"docs", "performance.md"'],
    why: "writes the perf baseline numbers, only when PERF_BASELINE is set; no pictures",
  },
  "nothing-hidden.spec.ts": {
    allowed: ['"docs", "testing-coverage"'],
    why: "reads the nothing-hidden baseline; rewrites it only when PNV_NH_UPDATE_BASELINE is set; no pictures",
  },
  "tutorials/models/model-walkthroughs.spec.ts": {
    allowed: ['"../../../../docs/reference-models"'],
    why: "checks each reference model has its page",
  },
};

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return walk(full);
    return /\.(ts|tsx|js|mjs)$/.test(name) ? [full] : [];
  });
}

/** Drops comments so a doc comment that names docs/ doesn't count. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

/**
 * A string that reaches into docs/: "../../docs/…", "../docs", or a bare
 * "docs" segment passed to path.join / path.resolve.
 */
const DOCS_PATH = /["'`](?:\.\.\/)+docs(?:\/|["'`])|path\.(?:join|resolve)\([^)]*["'`]docs["'`]/;

const files = walk(E2E).map((f) => path.relative(E2E, f).split(path.sep).join("/"));

describe("docs pictures are written only through e2e/docsShots.ts (#477)", () => {
  it("no spec names a path inside docs/ except the read-only ones listed", () => {
    const offenders = files.filter((rel) => {
      if (rel === HELPER) return false;
      let text = code(readFileSync(path.join(E2E, rel), "utf8"));
      for (const literal of READS_ONLY[rel]?.allowed ?? []) text = text.split(literal).join('"read-only"');
      return DOCS_PATH.test(text);
    });
    expect(
      offenders,
      "these write into docs/ directly; take the folder from docsShotsDir() / docsShot() in e2e/docsShots.ts",
    ).toEqual([]);
  });

  it("the read-only list names files that exist and still use each listed path", () => {
    const stale = Object.entries(READS_ONLY).flatMap(([rel, { allowed }]) => {
      if (!files.includes(rel)) return [rel];
      const text = code(readFileSync(path.join(E2E, rel), "utf8"));
      return allowed.filter((literal) => !text.includes(literal)).map((literal) => `${rel}: ${literal}`);
    });
    expect(stale).toEqual([]);
  });
});

describe("docsShotsDir picks the folder from PNV_DOCS_SHOTS (#477)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("defaults to frontend/test-results/docs-shots/", async () => {
    vi.stubEnv("PNV_DOCS_SHOTS", "");
    vi.stubEnv("DOCS_SHOTS", "");
    const { docsShotsDir, DOCS_SHOTS_ON } = await import("../e2e/docsShots");
    expect(DOCS_SHOTS_ON).toBe(false);
    expect(docsShotsDir("tutorials/assets/tour")).toBe(
      path.join(FRONTEND, "test-results", "docs-shots", "tutorials", "assets", "tour"),
    );
  });

  it("writes into docs/ with PNV_DOCS_SHOTS=1", async () => {
    vi.stubEnv("PNV_DOCS_SHOTS", "1");
    const { docsShotsDir, DOCS_SHOTS_ON } = await import("../e2e/docsShots");
    expect(DOCS_SHOTS_ON).toBe(true);
    expect(docsShotsDir("tutorials/assets/tour")).toBe(path.join(FRONTEND, "..", "docs", "tutorials", "assets", "tour"));
  });

  it("refuses a path that leaves docs/", async () => {
    const { docsShotsDir } = await import("../e2e/docsShots");
    expect(() => docsShotsDir("../backend")).toThrow();
    expect(() => docsShotsDir("/tmp/x")).toThrow();
  });
});
