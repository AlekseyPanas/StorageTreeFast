import type { ItemView } from "../../../shared/api/contracts.ts";
import type { FieldDefinition } from "../../../shared/domain/item.ts";
import { fieldValueOf } from "../../lib/itemDisplay.ts";

export type SortKey = "relevance" | "name" | "placement" | "id" | `field:${string}`;

export interface SortOrder {
  key: SortKey;
  ascending: boolean;
}

/** Sorts rows for both layouts; with no search, "relevance" means alphabetical. */
export function sortItems(
  items: ItemView[],
  order: SortOrder,
  relevanceOrder: Map<number, number>,
  fields: FieldDefinition[],
): ItemView[] {
  const direction = order.ascending ? 1 : -1;
  const keyOf = sortKeyFunction(order.key, relevanceOrder, fields);
  return [...items].sort((first, second) => {
    const firstKey = keyOf(first);
    const secondKey = keyOf(second);
    if (firstKey < secondKey) return -direction;
    if (firstKey > secondKey) return direction;
    return 0;
  });
}

function sortKeyFunction(
  key: SortKey,
  relevanceOrder: Map<number, number>,
  fields: FieldDefinition[],
): (item: ItemView) => string | number {
  if (key === "relevance" && relevanceOrder.size > 0)
    return (item) => relevanceOrder.get(item.id) ?? Number.MAX_SAFE_INTEGER;
  if (key === "relevance" || key === "name") return (item) => item.name.toLowerCase();
  if (key === "id") return (item) => item.id;
  if (key === "placement") return (item) => item.volumeLabel.toLowerCase();

  const field = fields.find((candidate) => `field:${candidate.key}` === key);
  return (item) => {
    const value = field ? fieldValueOf(item, field) : null;
    return typeof value === "boolean" ? (value ? 0 : 1) : String(value ?? "").toLowerCase();
  };
}
