import { useState } from "preact/hooks";

export type ColumnId = "name" | "placement" | "tags" | "id" | `field:${string}`;

const MINIMUM_WIDTH = 28;
type Layout = "wide" | "narrow";

const DEFAULT_WIDTHS: Record<Layout, Record<string, number>> = {
  wide: { name: 340, placement: 230, tags: 200, id: 52 },
  // A phone fits the checklist column, the name and the start of the placement.
  narrow: { name: 220, placement: 120 },
};
const DEFAULT_FIELD_WIDTH = 46;

/** Default for a column the user has not resized. */
export function defaultWidth(column: ColumnId, layout: Layout): number {
  return DEFAULT_WIDTHS[layout][column] ?? DEFAULT_FIELD_WIDTH;
}

/**
 * Column widths the user dragged, remembered on this device. Phones and wide
 * screens keep separate sets because the same widths rarely suit both.
 */
export function useColumnWidths(layout: Layout) {
  const storageKey = `storage-tree:column-widths:${layout}`;
  const [widths, setWidths] = useState<Record<string, number>>(() => {
    try {
      return JSON.parse(localStorage.getItem(storageKey) ?? "{}") as Record<string, number>;
    } catch {
      return {};
    }
  });

  const widthOf = (column: ColumnId) => widths[column] ?? defaultWidth(column, layout);
  /** Updates while dragging; `persist` stores the final width. */
  const resize = (column: ColumnId, width: number, persist: boolean) =>
    setWidths((current) => {
      const next = { ...current, [column]: Math.max(MINIMUM_WIDTH, Math.round(width)) };
      if (persist) localStorage.setItem(storageKey, JSON.stringify(next));
      return next;
    });
  const reset = () => {
    setWidths({});
    localStorage.removeItem(storageKey);
  };
  return { widthOf, resize, reset };
}
