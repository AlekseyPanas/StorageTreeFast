import type { ItemId } from "../../shared/domain/item.ts";
import type { InventoryOperation } from "../../shared/domain/operations.ts";
import { placementLinks, tryParsePlacement } from "../../shared/domain/placementSyntax.ts";

/** Every item id an operation acts on or points at (including ids inside placements). */
export function referencedItemIdsOf(operation: InventoryOperation): Set<ItemId> {
  const ids = new Set<ItemId>();
  const addPlacement = (text: string | undefined) => {
    const parsed = tryParsePlacement(text ?? "");
    for (const link of placementLinks(parsed.expression ?? [])) ids.add(link.parentId);
  };

  switch (operation.type) {
    case "create_item":
      addPlacement(operation.item.volume);
      addPlacement(operation.item.matter);
      break;
    case "update_item":
      ids.add(operation.itemId);
      addPlacement(operation.changes.volume);
      addPlacement(operation.changes.matter);
      break;
    case "delete_item":
      ids.add(operation.itemId);
      if (operation.reparentChildrenTo !== null) ids.add(operation.reparentChildrenTo);
      break;
    case "attach_photo":
      ids.add(operation.itemId);
      break;
    default:
      break;
  }
  return ids;
}

export function createdItemIdOf(operation: InventoryOperation): ItemId | null {
  return operation.type === "create_item" ? operation.item.id : null;
}
