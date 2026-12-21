import type { ItemView } from "../../shared/api/contracts.ts";
import type { Item, ItemId } from "../../shared/domain/item.ts";
import { formatPlacement } from "../../shared/domain/placementSyntax.ts";
import type { Inventory } from "../domain/inventory.ts";

/** Builds the client-facing view of an item: its parent links and readable placements. */
export function presentItem(inventory: Inventory, item: Item): ItemView {
  const labelOf = (itemId: ItemId) => inventory.getItem(itemId)?.name ?? `#${itemId}`;
  return {
    ...item,
    parents: inventory.parentLinksOf(item.id).map(({ parentId, relation, uncertain, spread }) => ({
      parentId,
      relation,
      uncertain,
      spread,
    })),
    volumeLabel: formatPlacement(inventory.placementOf(item, "volume").expression, labelOf),
    matterLabel: formatPlacement(inventory.placementOf(item, "matter").expression, labelOf),
  };
}
