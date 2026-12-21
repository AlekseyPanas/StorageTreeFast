/**
 * Core inventory records shared by the server and the web client.
 *
 * Placement fields (`volume`, `matter`) are stored as text in the compact
 * placement syntax (see placementSyntax.ts) so the backing spreadsheet stays
 * human readable. The server parses them into a PlacementExpression.
 */

export type ItemId = number;

/**
 * - place:    a fixed volume with no matter of its own (a state, a room, a cloud drive)
 * - item:     a physical or digital object; its volume follows its matter
 * - category: an "Except Explicitly Listed" (EEL) aggregate describing a class of
 *             things and where they generally live. Anything listed explicitly as its
 *             own item is an exception and is NOT part of the category.
 */
export type ItemKind = "place" | "item" | "category";

export const ITEM_KINDS: readonly ItemKind[] = ["place", "item", "category"];

export type FieldValue = string | number | boolean | null;

export interface Item {
  id: ItemId;
  name: string;
  kind: ItemKind;
  tags: string[];
  /** Sections the item is listed under; like tags, but sections split the table into segments. */
  sections: string[];
  /** Volume parents: where this lives. Placement syntax, e.g. "376, 678?". */
  volume: string;
  /** Matter parents: what this is a physical part of. Placement syntax, e.g. "372". */
  matter: string;
  /** Free text about what is probably inside (formerly the "pw/" suffix). */
  contents: string;
  notes: string;
  /** Photo references: app photo ids, or legacy URLs. */
  photos: string[];
  /** Values of user-defined columns, keyed by field key. */
  fields: Record<string, FieldValue>;
  updatedAt: string;
}

export type FieldType = "boolean" | "text" | "number";

export interface FieldDefinition {
  /** Stable machine key used in item.fields and search (e.g. "packed"). */
  key: string;
  label: string;
  type: FieldType;
  defaultValue: FieldValue;
  createdAt: string;
}

export interface TagDefinition {
  /** Full tag name; "Parent: Child" denotes a sub tag. */
  name: string;
  description: string;
}

/**
 * A major division of the inventory (the dark divider rows of the original sheet).
 * Sections are kept in display order; an item may belong to several.
 */
export interface SectionDefinition {
  name: string;
  description: string;
}

export const ROOT_ITEM_ID: ItemId = 0;

/** Returns the top level tag of a "Parent: Child" tag. */
export function topLevelTag(tag: string): string {
  return tag.split(":")[0]?.trim() ?? tag;
}
