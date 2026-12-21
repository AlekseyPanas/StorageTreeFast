/**
 * Inventory edits expressed as data. Every change to the inventory, whether made
 * directly in the UI or proposed by the AI, goes through one of these operations,
 * so validation, history and proposals all share a single code path.
 */

import type {
  FieldType,
  FieldValue,
  Item,
  ItemId,
  ItemKind,
  SectionDefinition,
  TagDefinition,
} from "./item.ts";

export type ItemChanges = Partial<
  Pick<
    Item,
    "name" | "kind" | "tags" | "sections" | "volume" | "matter" | "contents" | "notes" | "photos"
  >
> & {
  /** Merged into the existing field values rather than replacing them. */
  fields?: Record<string, FieldValue>;
};

export interface NewItem {
  id: ItemId;
  name: string;
  kind: ItemKind;
  tags: string[];
  /** Defaults to no sections. */
  sections?: string[];
  volume: string;
  matter: string;
  contents: string;
  notes: string;
  photos: string[];
  fields: Record<string, FieldValue>;
}

export interface CreateItemOperation {
  type: "create_item";
  item: NewItem;
}

export interface UpdateItemOperation {
  type: "update_item";
  itemId: ItemId;
  changes: ItemChanges;
}

export interface DeleteItemOperation {
  type: "delete_item";
  itemId: ItemId;
  /** Where children that referenced the deleted item should move. Required if it has children. */
  reparentChildrenTo: ItemId | null;
}

export interface AttachPhotoOperation {
  type: "attach_photo";
  itemId: ItemId;
  photoId: string;
}

export interface CreateFieldOperation {
  type: "create_field";
  key: string;
  label: string;
  fieldType: FieldType;
  defaultValue: FieldValue;
}

export interface DeleteFieldOperation {
  type: "delete_field";
  key: string;
}

export interface CreateTagOperation {
  type: "create_tag";
  tag: TagDefinition;
}

export interface CreateSectionOperation {
  type: "create_section";
  section: SectionDefinition;
  /** Index in the section order; appended at the end when omitted. */
  position?: number;
}

/** Renames (also on every item), re-describes and/or moves a section. */
export interface UpdateSectionOperation {
  type: "update_section";
  name: string;
  changes: { name?: string; description?: string };
  position?: number;
}

/** Removes the section and takes it off every item; the items themselves stay. */
export interface DeleteSectionOperation {
  type: "delete_section";
  name: string;
}

export type InventoryOperation =
  | CreateItemOperation
  | UpdateItemOperation
  | DeleteItemOperation
  | AttachPhotoOperation
  | CreateFieldOperation
  | DeleteFieldOperation
  | CreateTagOperation
  | CreateSectionOperation
  | UpdateSectionOperation
  | DeleteSectionOperation;

export type InventoryOperationType = InventoryOperation["type"];

/** Who initiated a change; recorded in history. */
export type ChangeSource = "user" | "ai-proposal" | "migration" | "system";
