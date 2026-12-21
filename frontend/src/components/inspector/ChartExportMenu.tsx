/**
 * Export ▾ on a chart (#615): the chart as a PNG (2×, on white, no app
 * chrome), as an SVG whose text stays editable, or the data it plots as CSV
 * in long format. The images are Plotly's own, from the bundle the charts
 * already load; the CSV is ours. A picture that is already an image (a
 * model's own matplotlib figure, #969) exports as that PNG only. A pop-up menu: its button toggles it, and
 * Escape or a click outside closes it (docs/dialog-inventory.md).
 */

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/common/Button";
import { useDismiss } from "@/components/common/dialog/useDismiss";
import { MENU_ROW_HOVER, menuRowColours } from "@/components/common/toolbarStyles";
import { Z_MENU } from "@/constants/zLayers";
import { useNotificationStore } from "@/stores/notificationStore";
import { exportAndTell } from "@/utils/exportAndTell";
import { record as recordActivity } from "@/utils/activityLog";
import { copyToClipboard } from "@/utils/revealPath";

export interface ChartFigure {
  data: any[];
  layout: Record<string, any>;
}

type Format = "png" | "svg" | "csv" | "yaml" | "snippet";

/** A data URL as a Blob, for the export (Plotly hands back data URLs). */
export function dataUrlBlob(url: string): Blob {
  const comma = url.indexOf(",");
  const head = url.slice(0, comma);
  const body = url.slice(comma + 1);
  const mime = /^data:([^;,]+)/.exec(head)?.[1] ?? "application/octet-stream";
  if (/;base64$/.test(head)) {
    const bin = atob(body);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }
  return new Blob([decodeURIComponent(body)], { type: mime });
}

async function figureImage(figure: ChartFigure, format: "png" | "svg"): Promise<Blob> {
  const mod: any = await import("plotly.js/dist/plotly");
  const Plotly = mod.default ?? mod;
  const { width, height } = figure.layout;
  // PNG at twice the size, for slides; an SVG has no pixels to double.
  const url: string = await Plotly.toImage(figure, { format, width, height, scale: format === "png" ? 2 : 1 });
  return dataUrlBlob(url);
}

export function ChartExportMenu({
  what,
  fileName,
  figure,
  csv,
  png,
  yaml,
  snippet,
  testId,
}: {
  /** The chart's name, for messages: "Composition Output". */
  what: string;
  /** The file name for a format: `stroop.node-values-by-trial.png`. */
  fileName: (ext: Format) => string;
  /** The figure as exported: see exportFigure in utils/chartSeries.ts. */
  figure?: () => ChartFigure;
  csv?: () => string;
  /** The picture as a PNG already drawn (#969): the menu then offers PNG only. */
  png?: () => Blob;
  /** The data in PsyNeuLink's own shape, with the model, version and run call (#615, rc5). */
  yaml?: () => string;
  /** A PsyNeuLink snippet that reads the same values from the nodes' logs, to copy. */
  snippet?: () => string;
  testId: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);
  // Escape or a pick gives the focus back to Export, so it isn't lost with the row.
  const close = () => {
    setOpen(false);
    opener.current?.focus();
  };
  useDismiss(open, close);

  const run = async (format: Format) => {
    close();
    recordActivity("menu", `${what} ▸ Export ▸ ${format === "snippet" ? "PsyNeuLink code" : format.toUpperCase()}`);
    if (format === "png" && png) {
      await exportAndTell(`the ${what} plot`, fileName("png"), png());
      return;
    }
    if (format === "csv" && csv) {
      await exportAndTell(`the ${what} data`, fileName("csv"), csv(), "text/csv");
      return;
    }
    if (format === "yaml" && yaml) {
      await exportAndTell(`the ${what} data`, fileName("yaml"), yaml(), "application/yaml");
      return;
    }
    if (format === "snippet" && snippet) {
      try {
        await copyToClipboard(snippet());
        useNotificationStore.getState().addNotification("success", `Copied the PsyNeuLink code that reads the ${what} values.`);
      } catch (e) {
        useNotificationStore.getState().addNotification("error", `Couldn't copy the PsyNeuLink code: ${e instanceof Error ? e.message : e}`);
      }
      return;
    }
    if (!figure) return;
    try {
      const blob = await figureImage(figure(), format as "png" | "svg");
      await exportAndTell(`the ${what} chart`, fileName(format), blob);
    } catch (e) {
      useNotificationStore
        .getState()
        .addNotification("error", `Couldn't draw the ${what} chart as ${format.toUpperCase()}: ${e instanceof Error ? e.message : e}`);
    }
  };

  const items: { id: Format; label: string; tip: string }[] = [
    png
      ? { id: "png", label: "PNG image", tip: "The plot as your model drew it, as a PNG image" }
      : { id: "png", label: "PNG image", tip: "The chart at twice its size, on white, for slides" },
    ...(figure
      ? [{ id: "svg" as const, label: "SVG image", tip: "The chart as a vector image whose text stays editable, for papers" }]
      : []),
    ...(csv
      ? [{ id: "csv" as const, label: "CSV data", tip: "What the chart plots, one row per point: trial, node, port, element, value" }]
      : []),
    ...(yaml
      ? [{ id: "yaml" as const, label: "YAML data", tip: "What the chart plots in PsyNeuLink's own shape (Trial, Pass, Time_step, value), with the model, PsyNeuLink version and run call" }]
      : []),
    ...(snippet
      ? [{ id: "snippet" as const, label: "Copy PsyNeuLink code", tip: "Copy the PsyNeuLink code that logs these values and reads them back with log.nparray_dictionary()" }]
      : []),
  ];

  return (
    <div ref={ref} style={{ position: "relative", display: "inline-flex" }}>
      <Button
        ref={opener}
        kind="small"
        data-testid={`${testId}-export`}
        aria-haspopup="menu"
        aria-expanded={open}
        data-tip={csv ? "Export this chart as an image, or its data as CSV" : "Export this plot as a PNG image"}
        onClick={() => setOpen((o) => !o)}
      >
        Export ▾
      </Button>
      {open && (
        <div
          role="menu"
          data-testid="chart-export-menu"
          style={{
            position: "absolute",
            top: "calc(100% + 4px)",
            right: 0,
            zIndex: Z_MENU,
            minWidth: 150,
            background: "var(--pnv-surface)",
            border: "1px solid var(--pnv-border)",
            borderRadius: 6,
            boxShadow: "var(--pnv-shadow-popover)",
            padding: 4,
            fontWeight: 400,
          }}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              data-testid={`chart-export-${item.id}`}
              data-tip={item.tip}
              onClick={() => void run(item.id)}
              onMouseEnter={(e) => (e.currentTarget.style.background = MENU_ROW_HOVER)}
              onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
              style={{
                display: "block",
                width: "100%",
                fontSize: "var(--pnv-fs-12)",
                textAlign: "left",
                padding: "5px 8px",
                border: "none",
                borderRadius: 4,
                cursor: "pointer",
                ...menuRowColours(false),
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
