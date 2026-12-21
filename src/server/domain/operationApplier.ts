import type { FieldDefinition, Item, ItemId } from "../../shared/domain/item.ts";
import { ROOT_ITEM_ID } from "../../shared/domain/item.ts";
import type {
  AttachPhotoOperation,
  CreateFieldOperation,
  CreateItemOperation,
  CreateSectionOperation,
  CreateTagOperation,
  DeleteFieldOperation,
  DeleteItemOperation,
  DeleteSectionOperation,
  InventoryOperation,
  UpdateItemOperation,
  UpdateSectionOperation,
} from "../../shared/domain/operations.ts";
import {
  canonicalizePlacement,
  formatPlacement,
  replaceReference,
  tryParsePlacement,
} from "../../shared/domain/placementSyntax.ts";
import type { Inventory } from "./inventory.ts";

/** Raised for operations that cannot be applied at all (as opposed to rule violations). */
export class OperationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OperationError";
  }
}

/** What an applied operation touched, used for persistence and history. */
export interface AppliedChange {
  operation: InventoryOperation;
  summary: string;
  /** Items written (created or updated), including children re-pointed by a delete. */
  upsertedItemIds: ItemId[];
  deletedItemIds: ItemId[];
  upsertedFieldKeys: string[];
  upsertedTagNames: string[];
  deletedFieldKeys: string[];
  /** True when the section list itself (names, descriptions, order) changed. */
  sectionsChanged: boolean;
  /** Snapshot of the primary item before the change, if it existed. */
  before: Item | null;
}

/**
 * Applies operations to an Inventory in place. It only enforces that an operation
 * makes sense (the item exists, the id is free...). Inventory rules are checked
 * afterwards by the validator on the resulting state.
 */
export class OperationApplier {
  private readonly now: () => string;

  constructor(now: () => string = () => new Date().toISOString()) {
    this.now = now;
  }

  apply(inventory: Inventory, operation: InventoryOperation): AppliedChange {
    switch (operation.type) {
      case "create_item":
        return this.createItem(inventory, operation);
      case "update_item":
        return this.updateItem(inventory, operation);
      case "delete_item":
        return this.deleteItem(inventory, operation);
      case "attach_photo":
        return this.attachPhoto(inventory, operation);
      case "create_field":
        return this.createField(inventory, operation);
      case "delete_field":
        return this.deleteField(inventory, operation);
      case "create_tag":
        return this.createTag(inventory, operation);
      case "create_section":
        return this.createSection(inventory, operation);
      case "update_section":
        return this.updateSection(inventory, operation);
      case "delete_section":
        return this.deleteSection(inventory, operation);
    }
  }

  private createItem(inventory: Inventory, operation: CreateItemOperation): AppliedChange {
    const draft = operation.item;
    if (inventory.hasItem(draft.id))
      throw new OperationError(`Item id ${draft.id} is already taken`);

    const item: Item = {
      ...draft,
      sections: draft.sections ?? [],
      name: draft.name.trim(),
      volume: canonicalizePlacement(draft.volume),
      matter: canonicalizePlacement(draft.matter),
      fields: { ...defaultFieldValues(inventory.allFields()), ...draft.fields },
      updatedAt: this.now(),
    };
    inventory.putItem(item);
    return this.itemChange(operation, `Created "${item.name}" (#${item.id})`, [item.id], null);
  }

  private updateItem(inventory: Inventory, operation: UpdateItemOperation): AppliedChange {
    const before = inventory.getItem(operation.itemId);
    if (!before) throw new OperationError(`Item ${operation.itemId} does not exist`);

    const { fields, ...scalarChanges } = operation.changes;
    const updated: Item = {
      ...before,
      ...scalarChanges,
      fields: { ...before.fields, ...fields },
      updatedAt: this.now(),
    };
    if (scalarChanges.name !== undefined) updated.name = scalarChanges.name.trim();
    if (scalarChanges.volume !== undefined)
      updated.volume = canonicalizePlacement(scalarChanges.volume);
    if (scalarChanges.matter !== undefined)
      updated.matter = canonicalizePlacement(scalarChanges.matter);

    inventory.putItem(updated);
    const changedKeys = Object.keys(operation.changes).join(", ");
    return this.itemChange(
      operation,
      `Updated "${updated.name}" (${changedKeys})`,
      [updated.id],
      structuredClone(before),
    );
  }

  private deleteItem(inventory: Inventory, operation: DeleteItemOperation): AppliedChange {
    const before = inventory.getItem(operation.itemId);
    if (!before) throw new OperationError(`Item ${operation.itemId} does not exist`);
    if (before.id === ROOT_ITEM_ID) throw new OperationError("EVERYTHING cannot be deleted");

    const childIds = [...new Set(inventory.childLinksOf(before.id).map((link) => link.childId))];
    if (childIds.length > 0 && operation.reparentChildrenTo === null) {
      throw new OperationError(
        `"${before.name}" still has ${childIds.length} item(s) inside it; choose where they should move`,
      );
    }

    for (const childId of childIds) {
      this.repointChild(inventory, childId, before.id, operation.reparentChildrenTo as ItemId);
    }
    inventory.removeItem(before.id);

    return buildChange(
      operation,
      `Deleted "${before.name}" (#${before.id})` +
        (childIds.length ? `, moved ${childIds.length} item(s)` : ""),
      {
        upsertedItemIds: childIds,
        deletedItemIds: [before.id],
        before: structuredClone(before),
      },
    );
  }

  private repointChild(inventory: Inventory, childId: ItemId, fromId: ItemId, toId: ItemId): void {
    const child = inventory.requireItem(childId);
    const repoint = (source: string) => {
      const parsed = tryParsePlacement(source);
      return parsed.expression
        ? formatPlacement(replaceReference(parsed.expression, fromId, toId))
        : source;
    };
    inventory.putItem({
      ...child,
      volume: repoint(child.volume),
      matter: repoint(child.matter),
      updatedAt: this.now(),
    });
  }

  private attachPhoto(inventory: Inventory, operation: AttachPhotoOperation): AppliedChange {
    const before = inventory.getItem(operation.itemId);
    if (!before) throw new OperationError(`Item ${operation.itemId} does not exist`);

    const photos = before.photos.includes(operation.photoId)
      ? before.photos
      : [...before.photos, operation.photoId];
    inventory.putItem({ ...before, photos, updatedAt: this.now() });
    return this.itemChange(
      operation,
      `Attached a photo to "${before.name}"`,
      [before.id],
      structuredClone(before),
    );
  }

  private createField(inventory: Inventory, operation: CreateFieldOperation): AppliedChange {
    if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(operation.key)) {
      throw new OperationError(
        `Field key "${operation.key}" must start with a letter and use letters, digits or _`,
      );
    }
    if (inventory.getField(operation.key))
      throw new OperationError(`Field "${operation.key}" already exists`);

    const field: FieldDefinition = {
      key: operation.key,
      label: operation.label || operation.key,
      type: operation.fieldType,
      defaultValue: operation.defaultValue,
      createdAt: this.now(),
    };
    inventory.putField(field);

    // Fill every existing item with the default so the column is immediately usable.
    const itemIds: ItemId[] = [];
    for (const item of inventory.allItems()) {
      inventory.putItem({ ...item, fields: { ...item.fields, [field.key]: field.defaultValue } });
      itemIds.push(item.id);
    }

    return buildChange(
      operation,
      `Added column "${field.label}" (default ${JSON.stringify(field.defaultValue)})`,
      {
        upsertedItemIds: itemIds,
        upsertedFieldKeys: [field.key],
      },
    );
  }

  private deleteField(inventory: Inventory, operation: DeleteFieldOperation): AppliedChange {
    const field = inventory.getField(operation.key);
    if (!field) throw new OperationError(`Field "${operation.key}" does not exist`);

    inventory.removeField(field.key);
    const itemIds: ItemId[] = [];
    for (const item of inventory.allItems()) {
      if (!(field.key in item.fields)) continue;
      const { [field.key]: _removed, ...remainingFields } = item.fields;
      inventory.putItem({ ...item, fields: remainingFields });
      itemIds.push(item.id);
    }

    return buildChange(operation, `Removed column "${field.label}"`, {
      upsertedItemIds: itemIds,
      deletedFieldKeys: [field.key],
    });
  }

  private createTag(inventory: Inventory, operation: CreateTagOperation): AppliedChange {
    const name = operation.tag.name.trim();
    if (!name) throw new OperationError("Tag name is required");
    if (inventory.hasTag(name)) throw new OperationError(`Tag "${name}" already exists`);

    inventory.putTag({ name, description: operation.tag.description });
    return buildChange(operation, `Added tag "${name}"`, {
      upsertedTagNames: [name],
    });
  }

  private createSection(inventory: Inventory, operation: CreateSectionOperation): AppliedChange {
    const name = operation.section.name.trim();
    if (!name) throw new OperationError("Section name is required");
    if (inventory.getSection(name)) throw new OperationError(`Section "${name}" already exists`);

    inventory.putSection({ name, description: operation.section.description }, operation.position);
    return buildChange(operation, `Added section "${name}"`, { sectionsChanged: true });
  }

  private updateSection(inventory: Inventory, operation: UpdateSectionOperation): AppliedChange {
    const existing = inventory.getSection(operation.name);
    if (!existing) throw new OperationError(`Section "${operation.name}" does not exist`);

    const newName = operation.changes.name?.trim() ?? existing.name;
    if (!newName) throw new OperationError("Section name is required");
    if (newName !== existing.name && inventory.getSection(newName))
      throw new OperationError(`Section "${newName}" already exists`);

    const position = operation.position ?? inventory.sectionIndex(existing.name);
    inventory.removeSection(existing.name);
    inventory.putSection(
      { name: newName, description: operation.changes.description ?? existing.description },
      position,
    );
    const itemIds =
      newName === existing.name
        ? []
        : this.replaceSectionOnItems(inventory, existing.name, newName);

    return buildChange(
      operation,
      newName === existing.name
        ? `Updated section "${newName}"`
        : `Renamed section "${existing.name}" to "${newName}"`,
      { sectionsChanged: true, upsertedItemIds: itemIds },
    );
  }

  private deleteSection(inventory: Inventory, operation: DeleteSectionOperation): AppliedChange {
    if (!inventory.getSection(operation.name))
      throw new OperationError(`Section "${operation.name}" does not exist`);

    inventory.removeSection(operation.name);
    const itemIds = this.replaceSectionOnItems(inventory, operation.name, null);
    return buildChange(
      operation,
      `Removed section "${operation.name}"` +
        (itemIds.length ? ` (from ${itemIds.length} item(s))` : ""),
      { sectionsChanged: true, upsertedItemIds: itemIds },
    );
  }

  /** Renames (or with null, removes) a section on every item listed under it. */
  private replaceSectionOnItems(
    inventory: Inventory,
    oldName: string,
    newName: string | null,
  ): ItemId[] {
    const itemIds: ItemId[] = [];
    for (const item of inventory.allItems()) {
      if (!item.sections.includes(oldName)) continue;
      const renamed = item.sections.flatMap((section) =>
        section === oldName ? (newName === null ? [] : [newName]) : [section],
      );
      inventory.putItem({ ...item, sections: [...new Set(renamed)], updatedAt: this.now() });
      itemIds.push(item.id);
    }
    return itemIds;
  }

  private itemChange(
    operation: InventoryOperation,
    summary: string,
    upsertedItemIds: ItemId[],
    before: Item | null,
  ): AppliedChange {
    return buildChange(operation, summary, { upsertedItemIds, before });
  }
}

function buildChange(
  operation: InventoryOperation,
  summary: string,
  parts: Partial<Omit<AppliedChange, "operation" | "summary">>,
): AppliedChange {
  return {
    operation,
    summary,
    upsertedItemIds: [],
    deletedItemIds: [],
    upsertedFieldKeys: [],
    upsertedTagNames: [],
    deletedFieldKeys: [],
    sectionsChanged: false,
    before: null,
    ...parts,
  };
}

export function defaultFieldValues(fields: FieldDefinition[]): Item["fields"] {
  return Object.fromEntries(fields.map((field) => [field.key, field.defaultValue]));
}
