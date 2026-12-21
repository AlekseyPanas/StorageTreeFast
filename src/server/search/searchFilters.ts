import type { FieldValue, Item, ItemId } from "../../shared/domain/item.ts";
import type { Inventory } from "../domain/inventory.ts";
import { alternativesOf, type SearchFilter } from "./searchQuery.ts";
import { tokenize } from "./textTokens.ts";

/** Context a filter may need beyond the item itself. */
export interface FilterContext {
  inventory: Inventory;
  itemIdsWithIssues: Set<ItemId>;
  /** Ancestors through definite links, or through "maybe" links too when `includePossible`. */
  ancestorIdsOf: (itemId: ItemId, includePossible: boolean) => Set<ItemId>;
}

export function matchesAllFilters(
  item: Item,
  filters: SearchFilter[],
  context: FilterContext,
): boolean {
  return filters.every((filter) => matchesFilter(item, filter, context) !== filter.negated);
}

function matchesFilter(item: Item, filter: SearchFilter, context: FilterContext): boolean {
  switch (filter.type) {
    case "id":
      return item.id === filter.itemId;
    case "kind":
      return alternativesOf(filter.text).some((kind) => item.kind.startsWith(kind.toLowerCase()));
    case "tag":
      return startsWithAny(item.tags, filter.text);
    case "section":
      return startsWithAny(item.sections, filter.text);
    case "has":
      return hasProperty(item, filter.what, context);
    case "field":
      return fieldMatches(item, filter.key, filter.value, context.inventory);
    case "ancestor":
      return isInsideMatchingAncestor(item, filter, context);
  }
}

/** True if any name starts with one of the "|" separated alternatives, ignoring case. */
function startsWithAny(names: string[], alternatives: string): boolean {
  const wanted = alternativesOf(alternatives).map((prefix) => prefix.toLowerCase());
  return names.some((name) => wanted.some((prefix) => name.toLowerCase().startsWith(prefix)));
}

function hasProperty(item: Item, what: string, context: FilterContext): boolean {
  if (what.startsWith("photo")) return item.photos.length > 0;
  if (what.startsWith("content")) return item.contents.trim().length > 0;
  if (what.startsWith("note")) return item.notes.trim().length > 0;
  if (what.startsWith("section")) return item.sections.length > 0;
  if (what.startsWith("issue")) return context.itemIdsWithIssues.has(item.id);
  if (what.startsWith("uncertain"))
    return context.inventory.parentLinksOf(item.id).some((link) => link.uncertain);
  if (what.startsWith("spread"))
    return context.inventory.parentLinksOf(item.id).some((link) => link.spread);
  return false;
}

/** Field keys and labels are matched case-insensitively so "Packed=true" works too. */
function fieldMatches(item: Item, key: string, expected: string, inventory: Inventory): boolean {
  const field = inventory
    .allFields()
    .find((candidate) =>
      [candidate.key, candidate.label].some((name) => name.toLowerCase() === key.toLowerCase()),
    );
  if (!field) return false;
  const actual = item.fields[field.key] ?? field.defaultValue;
  return alternativesOf(expected || " ").some((alternative) => valueMatches(actual, alternative));
}

function valueMatches(actual: FieldValue, expected: string): boolean {
  const normalizedExpected = expected.trim().toLowerCase();
  if (actual === null) return normalizedExpected === "" || normalizedExpected === "null";
  if (typeof actual === "boolean") return String(actual) === normalizedExpected;
  return String(actual).trim().toLowerCase() === normalizedExpected;
}

function isInsideMatchingAncestor(
  item: Item,
  filter: Extract<SearchFilter, { type: "ancestor" }>,
  context: FilterContext,
): boolean {
  const ancestorIds = context.ancestorIdsOf(item.id, filter.includePossible);
  if (filter.itemId !== null) return ancestorIds.has(filter.itemId);
  return alternativesOf(filter.text).some((alternative) =>
    hasAncestorNamed(ancestorIds, alternative, context.inventory),
  );
}

/** True if any ancestor's name contains every word of `text` (as word prefixes). */
function hasAncestorNamed(ancestorIds: Set<ItemId>, text: string, inventory: Inventory): boolean {
  const idMatch = /^#(\d+)$/.exec(text);
  if (idMatch) return ancestorIds.has(Number(idMatch[1]));

  const wantedTokens = tokenize(text);
  if (wantedTokens.length === 0) return true;
  for (const ancestorId of ancestorIds) {
    const nameTokens = tokenize(inventory.getItem(ancestorId)?.name ?? "");
    if (wantedTokens.every((wanted) => nameTokens.some((token) => token.startsWith(wanted))))
      return true;
  }
  return false;
}

/**
 * All transitive parents of an item through any relation. Spread links count
 * (part of the item really is there); "maybe" links only when asked for.
 */
export function collectAncestorIds(
  inventory: Inventory,
  itemId: ItemId,
  includePossible: boolean,
): Set<ItemId> {
  const ancestors = new Set<ItemId>();
  const pending = [itemId];
  while (pending.length > 0) {
    const currentId = pending.pop() as ItemId;
    for (const link of inventory.parentLinksOf(currentId)) {
      if (ancestors.has(link.parentId) || (link.uncertain && !includePossible)) continue;
      ancestors.add(link.parentId);
      pending.push(link.parentId);
    }
  }
  return ancestors;
}
