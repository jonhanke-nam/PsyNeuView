/**
 * The Run response names each output vector by its source node (#632).
 *
 * The backend called that list `outputLabels` until #459 renamed it to
 * `outputNames`, because PsyNeuLink's labels (`output_labels_dict`) own the
 * word "labels". This reads the new key, and the old one from a backend that
 * predates the rename, so the result rows keep their names either way.
 */
export function readOutputNames(data: {
  outputNames?: unknown;
  outputLabels?: unknown;
}): string[] | undefined {
  const names = data.outputNames ?? data.outputLabels;
  return Array.isArray(names) ? (names as string[]) : undefined;
}
