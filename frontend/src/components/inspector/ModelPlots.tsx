/**
 * "Your model's plots" (#969): the matplotlib figures a model's own script
 * draws, beside the Run tab's charts.
 *
 * A Run drives the model itself and never runs the script's own driver code
 * (its module-level run calls and the plotting after them), so its figures
 * only exist when the script is run as written. "Run the script" does that,
 * in the same model sandbox as a Run; the backend draws each figure as a PNG
 * in memory and sends it back (model_figures.py). Each one has the charts'
 * Export menu, offering the PNG.
 *
 * Out-of-date figures are kept and dimmed, with a note, once the code has
 * changed since they were drawn (docs/design-principles.md).
 */

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/common/Button";
import { DisclosureDetails } from "@/components/common/Disclosure";
import { useModelStore, selectExecPath } from "@/stores/modelStore";
import { STALE_STYLE, CHECK_DELAY_MS } from "@/stores/runStaleness";
import { cachedSourceHash } from "@/utils/sourceHash";
import { chartFileName } from "@/utils/chartSeries";
import { record as recordActivity } from "@/utils/activityLog";
import { ChartExportMenu, dataUrlBlob } from "./ChartExportMenu";

export interface ModelFigure {
  title: string;
  /** The PNG, base64. */
  png: string;
  width: number;
  height: number;
}

export interface ScriptPlots {
  figures: ModelFigure[];
  figuresLeftOut: { title: string; reason: string }[];
  scriptError: { type: string; message: string; line: number | null } | null;
  seconds?: number;
}

/** The figures' file names: `<model>.<title>.png`, numbered when titles repeat. */
export function figureFileNames(modelPath: string | null, figures: readonly ModelFigure[]): string[] {
  const seen = new Map<string, number>();
  return figures.map((f) => {
    const base = chartFileName(modelPath, f.title || "plot", "png");
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : base.replace(/\.png$/, `-${n}.png`);
  });
}

function scriptErrorText(e: NonNullable<ScriptPlots["scriptError"]>): string {
  const where = e.line ? ` (line ${e.line})` : "";
  return `The script stopped with ${e.type}${where}: ${e.message}`;
}

export function ModelPlotsView({
  plots,
  modelPath,
  stale = false,
}: {
  plots: ScriptPlots;
  modelPath: string | null;
  stale?: boolean;
}) {
  const names = figureFileNames(modelPath, plots.figures);
  return (
    <div data-testid="model-plots-result" style={stale ? STALE_STYLE : undefined}>
      {stale && (
        <div data-testid="model-plots-stale" style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-hint)", marginBottom: 6 }}>
          The code has changed since these plots were drawn. Run the script again to bring them up to date.
        </div>
      )}
      {plots.scriptError && (
        <div data-testid="model-plots-error" style={{ fontSize: "var(--pnv-fs-12)", color: "var(--pnv-danger)", marginBottom: 6 }}>
          {scriptErrorText(plots.scriptError)}
        </div>
      )}
      {plots.figures.length === 0 && (
        <div data-testid="model-plots-none" style={{ fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-muted)" }}>
          The script didn't draw any plots.
        </div>
      )}
      {plots.figures.map((f, i) => {
        const url = `data:image/png;base64,${f.png}`;
        return (
          <figure key={i} data-testid="model-plot" style={{ margin: "0 0 12px 0" }}>
            <figcaption
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                fontSize: "var(--pnv-fs-12)",
                fontWeight: 600,
                color: "var(--pnv-text-body)",
                marginBottom: 4,
              }}
            >
              <span data-testid="model-plot-title">{f.title}</span>
              <ChartExportMenu
                what={f.title}
                fileName={() => names[i]}
                png={() => dataUrlBlob(url)}
                testId={`model-plot-${i}`}
              />
            </figcaption>
            <img
              src={url}
              alt={f.title}
              width={f.width}
              height={f.height}
              style={{ maxWidth: "100%", height: "auto", border: "1px solid var(--pnv-border-faint)" }}
            />
          </figure>
        );
      })}
      {plots.figuresLeftOut.length > 0 && (
        <div data-testid="model-plots-left-out" style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-hint)" }}>
          Not shown:{" "}
          {plots.figuresLeftOut.map((x) => `${x.title}, because ${x.reason}`).join("; ")}.
        </div>
      )}
    </div>
  );
}

/** The section in the Run tab: a button to run the script, and its plots. */
export function ModelPlots() {
  const filePath = useModelStore((s) => s.filePath);
  const execPath = useModelStore(selectExecPath);
  const source = useModelStore((s) => s.source);
  const [plots, setPlots] = useState<ScriptPlots | null>(null);
  const [ranHash, setRanHash] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const runId = useRef(0);

  // Another model: nothing from the last one.
  useEffect(() => {
    runId.current += 1;
    setPlots(null);
    setRanHash(null);
    setError(null);
    setRunning(false);
  }, [filePath]);

  // Dimmed once the code differs from what ran; hashed only after edits pause.
  useEffect(() => {
    if (!ranHash) {
      setStale(false);
      return;
    }
    const t = setTimeout(() => setStale(cachedSourceHash(source) !== ranHash), CHECK_DELAY_MS);
    return () => clearTimeout(t);
  }, [source, ranHash]);

  if (!filePath || !/\.py$/.test(filePath)) return null;

  const run = async () => {
    if (!execPath) return;
    const id = ++runId.current;
    setRunning(true);
    setError(null);
    const hash = cachedSourceHash(useModelStore.getState().source);
    recordActivity("run", "Ran the model's script for its plots");
    try {
      const resp = await fetch("/api/model/run-script", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file_path: execPath }),
      });
      const body = await resp.json().catch(() => null);
      if (id !== runId.current) return;
      if (!resp.ok) {
        const detail = body?.detail;
        setError(typeof detail === "string" ? detail : detail?.message || "The script couldn't be run.");
        return;
      }
      setPlots(body as ScriptPlots);
      setRanHash(hash);
    } catch (e) {
      if (id === runId.current) setError(`The script couldn't be run: ${e instanceof Error ? e.message : e}`);
    } finally {
      if (id === runId.current) setRunning(false);
    }
  };

  const stop = () => {
    void fetch("/api/model/stop-run", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  };

  return (
    <DisclosureDetails
      testId="model-plots"
      remember="run.modelPlots"
      style={{ marginTop: 12 }}
      summaryStyle={{ fontSize: "var(--pnv-fs-12)", color: "var(--pnv-text-muted)", cursor: "pointer", fontWeight: 500 }}
      summary="Your model's plots"
    >
      <div style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-hint)", margin: "4px 0 6px 0" }}>
        Runs your script as written, its own runs included, as <code>python</code> would, and shows the plots it draws
        with matplotlib. It runs in the same sandbox as a Run.
      </div>
      <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
        <Button
          kind="small"
          data-testid="model-plots-run"
          disabled={running || !execPath}
          data-tip="Run the script as written and show the plots it draws"
          onClick={() => void run()}
        >
          {running ? "Running the script…" : plots ? "Run the script again" : "Run the script"}
        </Button>
        {running && (
          <Button kind="small" data-testid="model-plots-stop" data-tip="Stop the script" onClick={stop}>
            Stop
          </Button>
        )}
      </div>
      {error && (
        <div data-testid="model-plots-request-error" style={{ fontSize: "var(--pnv-fs-12)", color: "var(--pnv-danger)", marginBottom: 6 }}>
          {error}
        </div>
      )}
      {plots && <ModelPlotsView plots={plots} modelPath={filePath} stale={stale} />}
    </DisclosureDetails>
  );
}
