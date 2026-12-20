import type { ItemView } from "../../shared/api/contracts.ts";
import type { FieldDefinition, FieldValue } from "../../shared/domain/item.ts";

export const KIND_ICONS: Record<ItemView["kind"], string> = {
  place: "📍",
  item: "📦",
  category: "🗂️",
};
export const KIND_LABELS: Record<ItemView["kind"], string> = {
  place: "Place",
  item: "Item",
  category: "Category (EEL)",
};

/**
 * "CA › CALI CLOSET". The first two levels (EVERYTHING, then PHYSICAL or DIGITAL)
 * are the same for almost everything, so they are dropped when there is more to show.
 */
export function pathLabel(item: ItemView): string {
  const meaningful =
    item.path.length > 2 ? item.path.slice(2) : item.path.filter((ancestor) => ancestor.id !== 0);
  return meaningful.map((ancestor) => ancestor.name).join(" › ");
}

export function fieldValueOf(item: ItemView, field: FieldDefinition): FieldValue {
  return item.fields[field.key] ?? field.defaultValue;
}

export function formatFieldValue(value: FieldValue): string {
  if (value === null || value === "") return "";
  if (typeof value === "boolean") return value ? "✓" : "";
  return String(value);
}

/** Parses text typed into a field cell according to the field type. */
export function parseFieldInput(field: FieldDefinition, text: string): FieldValue {
  if (field.type === "boolean") return /^(true|yes|1|✓)$/i.test(text.trim());
  if (field.type === "number") return text.trim() === "" ? null : Number(text);
  return text;
}
