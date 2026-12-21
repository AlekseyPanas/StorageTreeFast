import type { ItemView } from "../../shared/api/contracts.ts";
import type { InventoryOperation, ItemChanges } from "../../shared/domain/operations.ts";
import { formatPlacement, tryParsePlacement } from "../../shared/domain/placementSyntax.ts";

/** One "label: before → after" line of a proposal preview. */
export interface ChangeLine {
  label: string;
  before: string;
  after: string;
}

export interface OperationDescription {
  title: string;
  lines: ChangeLine[];
  photoId?: string;
}

type ItemLookup = (itemId: number) => ItemView | undefined;

/** Turns an operation into human readable lines, with ids replaced by names. */
export function describeOperation(
  operation: InventoryOperation,
  lookup: ItemLookup,
): OperationDescription {
  const nameOf = (itemId: number) => lookup(itemId)?.name ?? `#${itemId}`;
  const placementLabel = (text: string) => {
    const parsed = tryParsePlacement(text);
    return parsed.expression ? formatPlacement(parsed.expression, nameOf) : text;
  };

  switch (operation.type) {
    case "create_item": {
      const { item } = operation;
      return {
        title: `New ${item.kind}: ${item.name}`,
        lines: [
          { label: "in", before: "", after: placementLabel(item.volume) },
          { label: "part of", before: "", after: placementLabel(item.matter) },
          { label: "tags", before: "", after: item.tags.join("; ") },
          { label: "sections", before: "", after: (item.sections ?? []).join("; ") },
          { label: "contains", before: "", after: item.contents },
          { label: "notes", before: "", after: item.notes },
        ].filter((line) => line.after),
      };
    }
    case "update_item": {
      const item = lookup(operation.itemId);
      return {
        title: `Change ${nameOf(operation.itemId)}`,
        lines: changeLines(operation.changes, item, placementLabel),
      };
    }
    case "delete_item":
      return {
        title: `Delete ${nameOf(operation.itemId)}`,
        lines:
          operation.reparentChildrenTo === null
            ? []
            : [
                {
                  label: "move contents to",
                  before: "",
                  after: nameOf(operation.reparentChildrenTo),
                },
              ],
      };
    case "attach_photo":
      return {
        title: `Attach photo to ${nameOf(operation.itemId)}`,
        lines: [],
        photoId: operation.photoId,
      };
    case "create_field":
      return {
        title: `New column ${operation.label}`,
        lines: [{ label: "default", before: "", after: JSON.stringify(operation.defaultValue) }],
      };
    case "delete_field":
      return { title: `Delete column ${operation.key}`, lines: [] };
    case "create_tag":
      return {
        title: `New tag ${operation.tag.name}`,
        lines: [{ label: "description", before: "", after: operation.tag.description }],
      };
    case "create_section":
    case "update_section":
    case "delete_section":
      return describeSectionOperation(operation);
  }
}

function describeSectionOperation(
  operation: Extract<
    InventoryOperation,
    { type: "create_section" | "update_section" | "delete_section" }
  >,
): OperationDescription {
  switch (operation.type) {
    case "create_section":
      return {
        title: `New section ${operation.section.name}`,
        lines: [{ label: "description", before: "", after: operation.section.description }],
      };
    case "update_section":
      return {
        title: `Change section ${operation.name}`,
        lines: [
          { label: "name", before: operation.name, after: operation.changes.name ?? "" },
          {
            label: "description",
            before: "",
            after: operation.changes.description ?? "",
          },
          {
            label: "position",
            before: "",
            after: operation.position === undefined ? "" : String(operation.position + 1),
          },
        ].filter((line) => line.after),
      };
    case "delete_section":
      return { title: `Delete section ${operation.name}`, lines: [] };
  }
}

function changeLines(
  changes: ItemChanges,
  item: ItemView | undefined,
  placementLabel: (text: string) => string,
): ChangeLine[] {
  const lines: ChangeLine[] = [];
  if (changes.name !== undefined)
    lines.push({ label: "name", before: item?.name ?? "", after: changes.name });
  if (changes.kind !== undefined)
    lines.push({ label: "kind", before: item?.kind ?? "", after: changes.kind });
  if (changes.volume !== undefined) {
    lines.push({
      label: "placement",
      before: item ? placementLabel(item.volume) : "",
      after: placementLabel(changes.volume),
    });
  }
  if (changes.matter !== undefined) {
    lines.push({
      label: "part of",
      before: item ? placementLabel(item.matter) : "",
      after: placementLabel(changes.matter),
    });
  }
  if (changes.tags !== undefined)
    lines.push({
      label: "tags",
      before: item?.tags.join("; ") ?? "",
      after: changes.tags.join("; "),
    });
  if (changes.sections !== undefined)
    lines.push({
      label: "sections",
      before: item?.sections.join("; ") ?? "",
      after: changes.sections.join("; "),
    });
  if (changes.contents !== undefined)
    lines.push({ label: "contains", before: item?.contents ?? "", after: changes.contents });
  if (changes.notes !== undefined)
    lines.push({ label: "notes", before: item?.notes ?? "", after: changes.notes });
  for (const [key, value] of Object.entries(changes.fields ?? {})) {
    lines.push({
      label: key,
      before: JSON.stringify(item?.fields[key] ?? null),
      after: JSON.stringify(value),
    });
  }
  return lines;
}
