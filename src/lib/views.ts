import { formatPercent } from "./format";

// Row shaping for the read-only views (slice S2). These functions turn the
// sliced IPC results into display rows, computing each row's share of a
// total. They are pure: all data still comes from the Rust index via IPC,
// React only holds the shaped rows as UI state.

/** Minimal shape of an extension stat as returned by `index_extension_stats`. */
export interface ExtensionStatLike {
  extension: string;
  total_size: number;
  count: number;
}

/** Minimal shape of a file node as returned by `index_top_files`. */
export interface FileLike {
  name: string;
  size_logical: number;
}

export interface ExtensionRow {
  /** Extension as returned by the backend ("" when files have none). */
  extension: string;
  /** Display label: the extension, or "(none)" when empty. */
  label: string;
  total_size: number;
  count: number;
  /** Share of the root total size, 0 to 100. */
  percentValue: number;
  /** `percentValue` formatted, e.g. "83.3%". */
  percent: string;
}

export interface TopFileRow {
  name: string;
  size_logical: number;
  /** Share of the root total size, 0 to 100. */
  percentValue: number;
  /** `percentValue` formatted, e.g. "55.6%". */
  percent: string;
}

/** Numeric share of `total`, 0 when `total` is 0 or invalid. */
export function percentOf(part: number, total: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) {
    return 0;
  }
  return (part / total) * 100;
}

/** Extension stats shaped for display, order preserved (backend returns
 *  size descending). Percentages are shares of the root total size. */
export function extensionRows(
  stats: ExtensionStatLike[],
  rootTotal: number,
): ExtensionRow[] {
  return stats.map((s) => ({
    extension: s.extension,
    label: s.extension === "" ? "(none)" : s.extension,
    total_size: s.total_size,
    count: s.count,
    percentValue: percentOf(s.total_size, rootTotal),
    percent: formatPercent(s.total_size, rootTotal),
  }));
}

/** Top files shaped for display, order preserved. Percentages are shares
 *  of the root total size. */
export function topFileRows(files: FileLike[], rootTotal: number): TopFileRow[] {
  return files.map((f) => ({
    name: f.name,
    size_logical: f.size_logical,
    percentValue: percentOf(f.size_logical, rootTotal),
    percent: formatPercent(f.size_logical, rootTotal),
  }));
}
