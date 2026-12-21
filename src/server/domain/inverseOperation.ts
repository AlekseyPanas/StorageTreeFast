import type { Item } from "../../shared/domain/item.ts";
import type { InventoryOperation } from "../../shared/domain/operations.ts";
import type { HistoryEntry } from "../../shared/domain/records.ts";

export type InverseResult =
  { ok: true; operation: InventoryOperation } | { ok: false; reason: string };

/**
 * The operation that reverts a logged change, built from the entry's "before"
 * snapshot. Deleting an item cannot restore where its contents were moved; they
 * stay in their new place.
 */
export function inverseOperationOf(entry: HistoryEntry): InverseResult {
  const before = entry.before ? (JSON.parse(entry.before) as Item) : null;
  const { operation } = entry;

  switch (operation.type) {
    case "create_item":
      return {
        ok: true,
        operation: { type: "delete_item", itemId: operation.item.id, reparentChildrenTo: null },
      };
    case "update_item":
    case "attach_photo":
      if (!before) return { ok: false, reason: "No earlier version was recorded" };
      return {
        ok: true,
        operation: { type: "update_item", itemId: before.id, changes: restorableFields(before) },
      };
    case "delete_item":
      if (!before) return { ok: false, reason: "No earlier version was recorded" };
      return {
        ok: true,
        operation: {
          type: "create_item",
          item: { ...restorableFields(before), id: before.id, fields: before.fields },
        },
      };
    case "create_field":
      return { ok: true, operation: { type: "delete_field", key: operation.key } };
    case "create_section":
      return { ok: true, operation: { type: "delete_section", name: operation.section.name } };
    default:
      return { ok: false, reason: `Undo is not supported for ${operation.type.replace("_", " ")}` };
  }
}

function restorableFields(item: Item) {
  const { name, kind, tags, sections, volume, matter, contents, notes, photos, fields } = item;
  return { name, kind, tags, sections, volume, matter, contents, notes, photos, fields };
}
