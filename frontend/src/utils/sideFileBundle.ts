/**
 * The files of a model the code editor can show (#407, #631): its code and
 * its side files. Pure, so the rules are tested without the store.
 */

import type { SidecarView } from "@/utils/sidecarApi";

export type BundleEntry = { kind: string; name: string; variant?: string };

/** A stable id for an entry: "source" for the code, kind + name for a side file. */
export const bundleEntryId = (b: { kind: string; variant?: string }): string =>
  b.kind === "source" ? "source" : `${b.kind}:${b.variant ?? ""}`;

/**
 * The bundle again, after its side files changed (#606 B3): Add, Rename,
 * Copy or Delete of a layout or element names file. The code and any other
 * entry (trained weights) stay; the layout and element names entries are
 * the list's, in the order /model/load gives them.
 */
export function bundleFromSidecars(previous: BundleEntry[], view: SidecarView): BundleEntry[] {
  const kept = previous.filter((b) => b.kind !== "labels" && b.kind !== "layout");
  const source = kept.filter((b) => b.kind === "source");
  const others = kept.filter((b) => b.kind !== "source");
  const labels = view.settings.filter((e) => !e.missing).map((e) => ({ kind: "labels", variant: e.name, name: e.file }));
  const layouts = view.layouts.filter((e) => !e.missing).map((e) => ({ kind: "layout", variant: e.name, name: e.file }));
  return [...source, ...labels, ...layouts, ...others];
}

/**
 * Whether the file shown is still one of the model's (#606 B3, B6): a reload
 * keeps it; a deleted one goes back to the code, so typing there can't make
 * its file again.
 */
export function stillThere(bundle: BundleEntry[], selected: string): boolean {
  return selected === "source" || bundle.some((b) => bundleEntryId(b) === selected);
}
