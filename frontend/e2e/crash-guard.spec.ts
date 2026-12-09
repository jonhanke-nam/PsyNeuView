/**
 * The browser tests' crash guard (#684): a Python crash report that appears
 * during a run fails it, naming the test running then. A stand-in reports
 * folder takes the place of ~/Library/Logs/DiagnosticReports; nothing
 * crashes for real. No browser is needed.
 */
import { expect, test } from "@playwright/test";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { describe, isPythonReport, message, parseCaptureTime, snapshot, testsAt } from "./crashGuard";

function ips(when: Date, pid = 66453): string {
  // macOS's shape: a header line, then the report as JSON; the time in local form with an offset.
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  const t = when;
  const capture =
    `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())} ` +
    `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:${pad(t.getUTCSeconds())}.${pad(t.getUTCMilliseconds(), 3)}0 +0000`;
  return (
    JSON.stringify({ app_name: "Python", bug_type: "309" }) +
    "\n" +
    JSON.stringify({
      captureTime: capture,
      pid,
      exception: { type: "EXC_BAD_ACCESS", signal: "SIGSEGV" },
      faultingThread: 1,
      usedImages: [{ name: "Python" }],
      threads: [{ frames: [] }, { frames: [{ imageIndex: 0, symbol: "dump_frame" }] }],
    })
  );
}

test.describe("crash guard (#684) @ci", () => {
  test("reads macOS's capture time", () => {
    expect(parseCaptureTime("2026-12-09 09:43:11.0058 -0500")).toBe(Date.parse("2026-12-09T14:43:11.005Z"));
    expect(parseCaptureTime("not a time")).toBeNull();
  });

  test("counts only Python's reports", () => {
    expect(isPythonReport("Python-2026-12-09-094314.ips")).toBe(true);
    expect(isPythonReport("python3.13-2026-12-09-094314.ips")).toBe(true);
    expect(isPythonReport("Safari-2026-12-09-094314.ips")).toBe(false);
  });

  test("a new report is named with the test running when Python crashed", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "pnv-reports-"));
    writeFileSync(path.join(dir, "Python-2026-01-01-000000.ips"), "earlier");
    const before = new Set(snapshot(dir));
    const now = Date.now();
    writeFileSync(path.join(dir, "Python-2026-12-09-094314.ips"), ips(new Date(now)));
    const fresh = snapshot(dir).filter((n) => !before.has(n));
    expect(fresh).toEqual(["Python-2026-12-09-094314.ips"]);

    const d = describe(path.join(dir, fresh[0]));
    expect(d.signal).toBe("SIGSEGV");
    expect(Math.abs((d.time ?? 0) - now)).toBeLessThan(5);
    const windows = [
      { title: "a › before", start: now - 20_000, end: now - 10_000 },
      { title: "b › the one that crashed", start: now - 1000, end: now + 1000 },
    ];
    const text = message([path.join(dir, fresh[0])], windows);
    expect(text).toContain("CRASH GUARD (#684)");
    expect(text).toContain("during: b › the one that crashed");
    expect(text).toContain("Python dump_frame");
  });

  test("a crash between tests names the last test before it", () => {
    const now = Date.now();
    expect(testsAt(now, [{ title: "x", start: now - 20_000, end: now - 10_000 }])).toEqual(["x (the last test before it)"]);
    expect(testsAt(null, [])).toEqual([]);
  });
});
