import { defineConfig, devices } from "@playwright/test";
import { execFileSync } from "child_process";
import { mkdtempSync, realpathSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";
import { staleDistReason } from "./e2e/distFreshness";
import { userAgentForHost } from "./e2e/hostPlatform";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const isDev = !!process.env.PW_DEV;

// The crash guard's notes (#684): one folder for the whole run, shared by the
// global setup, the reporter and the teardown (the config loads more than once).
process.env.PNV_CRASH_GUARD_STATE ??= mkdtempSync(path.join(tmpdir(), "pnv-crash-guard-"));

// Production mode serves frontend/dist as built. Refuse one older than the
// source, rather than test (and screenshot) the app as it was.
if (!isDev && !process.env.PW_ALLOW_STALE_DIST) {
  const why = staleDistReason(__dirname);
  if (why) throw new Error(`playwright.config: ${why}`);
}

// Production mode: allocate a free port at config-load time so parallel
// test runs or a concurrent dev server don't collide (#147). Dev mode
// keeps the conventional Vite + uvicorn ports so HMR-style iteration works.
//
// net.createServer().listen(0) is async in Node — address() returns null
// before the 'listening' event fires. We can't await from a config module,
// so we shell out to a one-liner child process which can actually wait.
function pickFreePort(): number {
  const script = `const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{process.stdout.write(String(s.address().port));s.close()})`;
  const out = execFileSync(process.execPath, ["-e", script], { encoding: "utf8" });
  const port = Number(out.trim());
  if (!Number.isFinite(port) || port <= 0) {
    throw new Error(`playwright.config: failed to allocate a free port (got ${JSON.stringify(out)})`);
  }
  return port;
}

// Playwright loads this config multiple times in a single run (once for
// the runner, again per worker). Cache the picked port via an env var so
// the webServer and baseURL agree across loads.
const PROD_PORT = (() => {
  if (process.env.PW_PROD_PORT) return Number(process.env.PW_PROD_PORT);
  const port = pickFreePort();
  process.env.PW_PROD_PORT = String(port);
  return port;
})();
const DEV_FRONTEND_PORT = 5173;
const DEV_BACKEND_PORT = 8000;

const baseURL = isDev
  ? `http://127.0.0.1:${DEV_FRONTEND_PORT}`
  : `http://127.0.0.1:${PROD_PORT}`;

const backendCwd = path.resolve(__dirname, "..", "backend");
const venvUvicorn = path.join(backendCwd, ".venv", "bin", "uvicorn");

// Per-session temp dirs keep working-copy mutations and any locally-saved
// models from the user's real backend/ working tree (#147). Each Playwright
// run gets its own dir; we deliberately don't clean it up on exit so trace
// failures can be inspected post-mortem.
//
// Cached via env var for the same reason PROD_PORT is — Playwright reloads
// this config across processes and we want the runner-spawned webServer and
// the worker-process baseURL to agree on the dir.
const sessionTmp = (() => {
  if (process.env.PW_SESSION_TMP) return process.env.PW_SESSION_TMP;
  const dir = mkdtempSync(path.join(tmpdir(), "psyneuview-e2e-"));
  process.env.PW_SESSION_TMP = dir;
  // #722: the one-time "Keep automatic versions?" question is answered (Not
  // now) for the run, so it doesn't appear on every spec's first edit. The
  // specs of that question reset it themselves.
  writeFileSync(path.join(dir, "psyneuview.json"), JSON.stringify({ checkpoints: { asked: true } }));
  return dir;
})();
const sessionModelsDir = path.join(sessionTmp, "models");
const sessionWorkingDir = path.join(sessionTmp, "working");
const sessionLayoutsDir = path.join(sessionTmp, "layouts");

// Playwright's webServer `env` replaces the child's environment rather
// than merging with it, so we have to fold process.env in explicitly or
// uvicorn loses PATH and can't resolve Python deps.
const harnessEnv: Record<string, string> = {
  ...(process.env as Record<string, string>),
  PSYNEUVIEW_TEST_MODE: "1",
  PSYNEUVIEW_MODELS_DIR: sessionModelsDir,
  PSYNEUVIEW_WORKING_DIR: sessionWorkingDir,
  // #1321: layouts and labels for read-only PsyNeuLink files (a stand-in
  // library model declared through /api/test/pnl-install) go here instead
  // of ~/.psyneuview/layouts, and the startup migration stays off.
  PSYNEUVIEW_LAYOUTS_DIR: sessionLayoutsDir,
  // #175: what the server keeps only for convenience (the PsyNeuLink examples'
  // load status) goes here instead of ~/.psyneuview/cache.
  PSYNEUVIEW_CACHE_DIR: path.join(sessionTmp, "cache"),
  // #1025: user preferences (~/.psyneuview.json) redirected into this session's
  // temp dir. Without it, any test touching a persisted setting — the global
  // sidecar-placement default, install history, recent files — writes to the
  // developer's real preferences file on whatever machine runs the suite.
  // Both spellings are correct: PSYNEUVIEW_ here, PSYNEUVIEW_ above. The env
  // names are genuinely split; see #1025.
  PSYNEUVIEW_CONFIG_FILE: path.join(sessionTmp, "psyneuview.json"),
  // Unsaved edits run from a private preview copy (#1029), by default under
  // ~/.psyneuview/previews. Keep this run's copies in its own temp dir (#160).
  PSYNEUVIEW_PREVIEW_ROOT: path.join(sessionTmp, "previews"),
  // #722: checkpoints (automatic versions) of the run's models, never in
  // ~/.psyneuview/checkpoints.
  PSYNEUVIEW_CHECKPOINTS_DIR: path.join(sessionTmp, "checkpoints"),
  // #616: the diary, never in ~/.psyneuview/notebook.
  PSYNEUVIEW_NOTEBOOK_DIR: path.join(sessionTmp, "notebook"),
  // The AI assistant (#179): its review state, previous versions, log and
  // key live in the session's temp folder, never in ~/.psyneuview or the
  // Keychain.
  PSYNEUVIEW_ASSISTANT_REVIEW_FILE: path.join(sessionTmp, "assistant", "review.json"),
  PSYNEUVIEW_ASSISTANT_STATE_DIR: path.join(sessionTmp, "assistant"),
  PSYNEUVIEW_ASSISTANT_LOG: path.join(sessionTmp, "assistant", "log.jsonl"),
  PSYNEUVIEW_ASSISTANT_KEY_STORE: "memory",
  // The operating-system sandbox for model runs (#311) lets a model write
  // only in its task folder and the declared output folders. Test models
  // write markers in the system temp folder, so it is declared here; the
  // review state and the app inside it stay protected by name.
  PSYNEUVIEW_OS_SANDBOX_WRITE_FOLDERS: realpathSync(tmpdir()),
};

const prodWebServer = {
  command: `${venvUvicorn} app.main:app --host 127.0.0.1 --port ${PROD_PORT}`,
  cwd: backendCwd,
  url: `http://127.0.0.1:${PROD_PORT}/health`,
  reuseExistingServer: !process.env.CI,
  timeout: 120_000,
  stdout: "pipe" as const,
  stderr: "pipe" as const,
  env: harnessEnv,
};

const devWebServers = [
  {
    command: `${venvUvicorn} app.main:app --host 127.0.0.1 --port ${DEV_BACKEND_PORT}`,
    cwd: backendCwd,
    url: `http://127.0.0.1:${DEV_BACKEND_PORT}/health`,
    reuseExistingServer: true,
    timeout: 120_000,
    stdout: "pipe" as const,
    stderr: "pipe" as const,
    env: harnessEnv,
  },
  {
    command: `npm run dev -- --port ${DEV_FRONTEND_PORT}`,
    cwd: __dirname,
    url: `http://127.0.0.1:${DEV_FRONTEND_PORT}`,
    reuseExistingServer: true,
    timeout: 60_000,
    env: {
      VITE_FRONTEND_PORT: String(DEV_FRONTEND_PORT),
      VITE_BACKEND_PORT: String(DEV_BACKEND_PORT),
    },
  },
];

export default defineConfig({
  testDir: "./e2e",
  // *.local.spec.ts are developer-run specs that need something the runners do
  // not have — a desktop app installed, macOS, Accessibility permission. They
  // are real tests, just not automatable here.
  testIgnore: "**/*.local.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }], ["./e2e/crashGuardReporter.ts"]]
    : [["list"], ["./e2e/crashGuardReporter.ts"]],
  // The crash guard (#684): a run during which Python crashes (macOS writes a
  // crash report) fails, naming the test. See e2e/crashGuard.ts.
  globalSetup: "./e2e/crashGuard.setup.ts",
  globalTeardown: "./e2e/crashGuard.teardown.ts",
  // Per-test budget. Playwright defaults to 30s, too tight for our backend-heavy
  // specs on a loaded CI runner — real model load+run (e.g. EGO in
  // reference-models-runnable) could exceed it and the test was killed mid-flight
  // ("Target page/browser has been closed"), a pure-infra flake now that these
  // are required checks (#160). 120s is a generous ceiling, not a target.
  timeout: 120_000,
  use: {
    baseURL,
    // #359: record a trace on every attempt and keep it only when that attempt
    // failed. "on-first-retry" traced the retry, so a test that failed and then
    // passed on retry left only the passing attempt's trace: nothing to
    // diagnose. Now the failed attempt's trace (and its screenshot, below) is
    // kept, a test that fails twice keeps both, and a passing test keeps none,
    // so artifacts for a green run don't grow.
    trace: "retain-on-failure",
    video: "on-first-retry",
    screenshot: "only-on-failure",
    // 10s was too tight for backend POSTs (model load / test reset) when the CI
    // backend is briefly slow — surfaced as "apiRequestContext.post: Timeout
    // 10000ms" across unrelated specs (#160).
    actionTimeout: 20_000,
    navigationTimeout: 30_000,
  },
  projects: [
    {
      name: "chromium",
      // The page is told the platform it really runs on, not the profile's
      // Windows, so the app's ⌘/Ctrl agrees with ControlOrMeta on every host
      // (#402; see e2e/hostPlatform.ts).
      use: {
        ...devices["Desktop Chrome"],
        userAgent: userAgentForHost(devices["Desktop Chrome"].userAgent),
      },
    },
  ],
  webServer: isDev ? devWebServers : prodWebServer,
});
