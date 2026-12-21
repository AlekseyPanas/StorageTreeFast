import { useState } from "preact/hooks";
import { GROUPING_LEVELS, type GroupingLevel } from "../lib/grouping.ts";
import type { SortOrder } from "../views/items/sortItems.ts";

/** How the Items tab groups and orders items; remembered on this device. */
export interface Arrangement {
  levels: GroupingLevel[];
  sort: SortOrder;
}

const STORAGE_KEY = "storage-tree:arrangement";
/** The "By section" checkbox this setting replaced. */
const OLD_BY_SECTION_KEY = "storage-tree:by-section";

const DEFAULT_ARRANGEMENT: Arrangement = {
  levels: [],
  sort: { key: "relevance", ascending: true },
};

function loadArrangement(): Arrangement {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Arrangement | null;
    if (stored) {
      const levels = stored.levels.filter((level) => GROUPING_LEVELS.includes(level));
      return { levels, sort: stored.sort ?? DEFAULT_ARRANGEMENT.sort };
    }
  } catch {
    // A damaged setting falls back to the default below.
  }
  const bySection = localStorage.getItem(OLD_BY_SECTION_KEY) === "1";
  return { ...DEFAULT_ARRANGEMENT, levels: bySection ? ["section"] : [] };
}

export function useArrangement(): [Arrangement, (arrangement: Arrangement) => void] {
  const [arrangement, setArrangement] = useState(loadArrangement);
  const store = (next: Arrangement) => {
    setArrangement(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  };
  return [arrangement, store];
}
