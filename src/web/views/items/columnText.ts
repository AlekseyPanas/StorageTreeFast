import { useState } from "preact/hooks";
import type { ColumnId } from "./columnWidths.ts";

/** Columns whose text can be cut to one line; the rest are short anyway. */
export const TEXT_COLUMNS: readonly ColumnId[] = ["name", "placement", "tags"];

const STORAGE_KEY = "storage-tree:single-line-columns";

/**
 * Which text columns are cut to a single line ("…"). By default every column shows its
 * full text, so nothing is hidden unless the user asks for it. Remembered on this device;
 * the tiles follow the same choice.
 */
export function useSingleLineColumns() {
  const [singleLine, setSingleLine] = useState<ReadonlySet<ColumnId>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]") as ColumnId[]);
    } catch {
      return new Set();
    }
  });

  const isSingleLine = (column: ColumnId) => singleLine.has(column);
  const toggle = (column: ColumnId) => {
    const next = new Set(singleLine);
    if (next.has(column)) next.delete(column);
    else next.add(column);
    setSingleLine(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]));
  };
  return { isSingleLine, toggle };
}

export type SingleLineColumns = ReturnType<typeof useSingleLineColumns>;
