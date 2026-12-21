import type { ItemView } from "../../shared/api/contracts.ts";
import type { TreeModel } from "./treeModel.ts";

/**
 * Find (like Ctrl+F) looks for literal text, ignoring case, in what each item shows
 * most: its name and what it probably contains. Unlike the filter it hides nothing;
 * the views mark matches and the find box jumps between them.
 */
export function findNeedle(findQuery: string): string {
  return findQuery.trim().toLowerCase();
}

export function matchesFind(item: ItemView, needle: string): boolean {
  if (!needle) return false;
  return item.name.toLowerCase().includes(needle) || item.contents.toLowerCase().includes(needle);
}

/** Splits text into plain and matching parts, for marking matches inside it. */
export function splitByNeedle(text: string, needle: string): { text: string; match: boolean }[] {
  if (!needle) return [{ text, match: false }];
  const lower = text.toLowerCase();
  const parts: { text: string; match: boolean }[] = [];
  let start = 0;
  for (let found = lower.indexOf(needle); found !== -1; found = lower.indexOf(needle, start)) {
    if (found > start) parts.push({ text: text.slice(start, found), match: false });
    parts.push({ text: text.slice(found, found + needle.length), match: true });
    start = found + needle.length;
  }
  if (start < text.length) parts.push({ text: text.slice(start), match: false });
  return parts;
}

/**
 * Items in the tree with a match somewhere below them, so the tree can open just
 * the branches that lead to matches.
 */
export function idsLeadingToMatches(
  model: TreeModel,
  itemsById: Map<number, ItemView>,
  needle: string,
): Set<number> {
  const leading = new Set<number>();
  if (!needle) return leading;
  const known = new Map<number, boolean>();

  // Whether anything strictly below `itemId` matches; `onBranch` stops cycles in bad data.
  const hasMatchBelow = (itemId: number, onBranch: Set<number>): boolean => {
    const cached = known.get(itemId);
    if (cached !== undefined) return cached;
    onBranch.add(itemId);
    let found = false;
    for (const edge of model.childrenOf.get(itemId) ?? []) {
      if (onBranch.has(edge.childId)) continue;
      const child = itemsById.get(edge.childId);
      const childMatches = child !== undefined && matchesFind(child, needle);
      if (hasMatchBelow(edge.childId, onBranch) || childMatches) found = true;
    }
    onBranch.delete(itemId);
    known.set(itemId, found);
    if (found) leading.add(itemId);
    return found;
  };

  for (const rootId of model.rootIds) hasMatchBelow(rootId, new Set());
  return leading;
}
