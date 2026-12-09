/**
 * The crash guard for browser tests (#684): a run during which Python
 * crashes fails, naming the test.
 *
 * Nothing may ever crash on the user's machine. On macOS a crashed Python
 * process (the server, a model worker) makes the system write a crash report
 * to ~/Library/Logs/DiagnosticReports (`Python-<date>.ips`,
 * `python3.13-<date>.ips`) and may show "Python quit unexpectedly".
 *
 * - The global setup (`crashGuard.setup.ts`) notes the reports already there.
 * - The reporter (`crashGuardReporter.ts`) notes when each test ran.
 * - The global teardown (`crashGuard.teardown.ts`) lists the reports again; a
 *   new one fails the run, with the test running when macOS caught the crash.
 *
 * The backend's pytest runs have the same guard (backend/tests/crash_guard.py);
 * docs/testing.md describes both. `PNV_CRASH_GUARD=off` turns it off for one
 * run; `PNV_CRASH_REPORTS_DIR` points it at another folder (its own spec).
 */

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync, appendFileSync, mkdirSync } from "fs";
import { tmpdir, userInfo } from "os";
import path from "path";

export const REPORTS_ENV = "PNV_CRASH_REPORTS_DIR";
export const OFF_ENV = "PNV_CRASH_GUARD";
/** Where the setup leaves its notes for the reporter and the teardown. */
export const STATE_ENV = "PNV_CRASH_GUARD_STATE";
/** Seconds either side of a test in which a crash still counts as that test's. */
const SLACK_MS = 3000;

export function reportsDir(): string | null {
  const override = process.env[REPORTS_ENV];
  if (override) return override;
  // The real home folder: test runs often set HOME to a temporary one.
  if (process.platform === "darwin") return path.join(userInfo().homedir, "Library", "Logs", "DiagnosticReports");
  return null;
}

export function enabled(): boolean {
  return !["off", "0", "false", "no"].includes((process.env[OFF_ENV] ?? "").trim().toLowerCase());
}

export function isPythonReport(name: string): boolean {
  const low = name.toLowerCase();
  return low.startsWith("python") && (low.endsWith(".ips") || low.endsWith(".crash"));
}

export function snapshot(dir: string | null = reportsDir()): string[] {
  if (!dir || !existsSync(dir)) return [];
  try {
    return readdirSync(dir).filter(isPythonReport).sort();
  } catch {
    return [];
  }
}

export interface ReportFacts {
  file: string;
  /** When macOS caught the crash (ms since the epoch), or the file's time. */
  time: number | null;
  pid: number | null;
  signal: string | null;
  frames: string[];
}

/** "2026-12-09 09:43:11.0058 -0500" as ms since the epoch. */
export function parseCaptureTime(text: unknown): number | null {
  if (typeof text !== "string") return null;
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(\.\d+)? ([+-])(\d{2})(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const ms = (m[3] ?? ".0").slice(0, 4).padEnd(4, "0");
  const t = Date.parse(`${m[1]}T${m[2]}${ms}${m[4]}${m[5]}:${m[6]}`);
  return Number.isNaN(t) ? null : t;
}

export function describe(file: string): ReportFacts {
  const out: ReportFacts = { file, time: null, pid: null, signal: null, frames: [] };
  let fileTime: number | null = null;
  try {
    fileTime = statSync(file).mtimeMs;
  } catch {
    // gone already: it still counts
  }
  try {
    const text = readFileSync(file, "utf8");
    const body = JSON.parse(text.slice(text.indexOf("\n") + 1));
    out.time = parseCaptureTime(body.captureTime) ?? fileTime;
    out.pid = typeof body.pid === "number" ? body.pid : null;
    out.signal = body.exception?.signal ?? null;
    const images = body.usedImages ?? [];
    const thread = body.threads?.[body.faultingThread ?? 0];
    for (const f of (thread?.frames ?? []).slice(0, 6)) {
      out.frames.push(`${images[f.imageIndex]?.name ?? "?"} ${f.symbol ?? "?"}`);
    }
  } catch {
    out.time = out.time ?? fileTime;
  }
  return out;
}

export interface TestWindow {
  title: string;
  start: number;
  end: number;
}

/** The tests running at `when` (else within a few seconds), else the last one before it. */
export function testsAt(when: number | null, windows: TestWindow[]): string[] {
  if (when == null) return [];
  for (const slack of [0, SLACK_MS]) {
    const hits = windows.filter((w) => w.start - slack <= when && when <= w.end + slack).map((w) => w.title);
    if (hits.length) return [...new Set(hits)];
  }
  const before = windows.filter((w) => w.end <= when).sort((a, b) => a.end - b.end);
  return before.length ? [`${before[before.length - 1].title} (the last test before it)`] : [];
}

export function message(files: string[], windows: TestWindow[]): string {
  const lines = [
    `CRASH GUARD (#684): Python crashed during this run; macOS wrote ${files.length} crash report(s).`,
    "Nothing may ever crash on the user's machine: this is a high-priority bug.",
  ];
  for (const file of files) {
    const d = describe(file);
    const who = testsAt(d.time, windows);
    lines.push(`- ${path.basename(file)}: ${d.signal ?? "crash"} in pid ${d.pid}`);
    lines.push(`  during: ${who.length ? who.join(", ") : "no test could be matched by time"}`);
    for (const f of d.frames) lines.push(`    ${f}`);
  }
  return lines.join("\n");
}

// ─── The notes shared by the setup, the reporter and the teardown ──────────

function stateDir(): string {
  return process.env[STATE_ENV] || path.join(tmpdir(), `pnv-crash-guard-${process.pid}`);
}

export function begin(): void {
  if (!enabled() || !reportsDir()) return;
  const dir = stateDir();
  mkdirSync(dir, { recursive: true });
  // The reporter and the teardown run in this same process, and read it from here.
  process.env[STATE_ENV] = dir;
  writeFileSync(path.join(dir, "before.json"), JSON.stringify(snapshot()));
  writeFileSync(path.join(dir, "tests.jsonl"), "");
}

export function noteTest(w: TestWindow): void {
  const dir = process.env[STATE_ENV];
  if (!dir) return;
  try {
    appendFileSync(path.join(dir, "tests.jsonl"), JSON.stringify(w) + "\n");
  } catch {
    // the guard must never break a run by itself
  }
}

/** The new reports' message, or null when there are none. */
export function end(): string | null {
  const dir = process.env[STATE_ENV];
  const reports = reportsDir();
  if (!enabled() || !dir || !reports) return null;
  let before: string[] = [];
  let windows: TestWindow[] = [];
  try {
    before = JSON.parse(readFileSync(path.join(dir, "before.json"), "utf8"));
  } catch {
    before = [];
  }
  try {
    windows = readFileSync(path.join(dir, "tests.jsonl"), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as TestWindow);
  } catch {
    windows = [];
  }
  const seen = new Set(before);
  const fresh = snapshot(reports).filter((n) => !seen.has(n));
  return fresh.length ? message(fresh.map((n) => path.join(reports, n)), windows) : null;
}
