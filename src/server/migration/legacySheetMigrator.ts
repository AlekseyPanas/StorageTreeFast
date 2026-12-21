/**
 * Converts the original StorageTree "Items" sheet (CSV export) into app records.
 *
 * Legacy layout: A tags | B id | C-E packing checkboxes | F notes | G name |
 * H parents | I computed parent names | J photo URL | K change marker.
 * Name suffixes are split into fields: "X pw/ Y" -> contents Y, "X;; Y" -> notes Y.
 * Parent text "<196>" meant a matter parent; it moves to the matter column.
 */

import type {
  FieldDefinition,
  Item,
  ItemKind,
  SectionDefinition,
  TagDefinition,
} from "../../shared/domain/item.ts";
import { ROOT_ITEM_ID } from "../../shared/domain/item.ts";
import { canonicalizePlacement, tryParsePlacement } from "../../shared/domain/placementSyntax.ts";

const COLUMN = {
  tags: 0,
  id: 1,
  prep1: 2,
  prep2: 3,
  prep4: 4,
  notes: 5,
  name: 6,
  parents: 7,
  photo: 9,
  change: 10,
};
const HEADER_ROW_COUNT = 2;

/** Legacy tag names that themselves contain commas, so they must not be split. */
const COMMA_TAGS = ["Tech: Wires, Cables, Chargers"];

export interface MigrationResult {
  items: Item[];
  fields: FieldDefinition[];
  tags: TagDefinition[];
  sections: SectionDefinition[];
  report: string[];
}

export function migrateLegacyRows(
  itemRows: string[][],
  legacyTags: TagDefinition[],
  now: string,
): MigrationResult {
  const report: string[] = [];
  const fields = legacyFields(now);
  const usedIds = new Set<number>();
  const rows = itemRows.slice(HEADER_ROW_COUNT);
  const highestId = Math.max(...rows.filter(isItemRow).map((row) => Number(cell(row, COLUMN.id))));
  let nextFreeId = highestId + 1;
  const sections = new SectionTracker();

  const items: Item[] = [];
  for (const row of rows) {
    if (!isItemRow(row)) {
      sections.readDivider(row);
      continue;
    }
    let itemId = Number(cell(row, COLUMN.id));
    if (usedIds.has(itemId)) {
      const newId = nextFreeId++;
      report.push(`Duplicate id ${itemId} for "${cell(row, COLUMN.name)}": given new id ${newId}.`);
      itemId = newId;
    }
    usedIds.add(itemId);
    const item = migrateRow(row, itemId, now, report);
    items.push({ ...item, sections: sections.sectionsFor(item) });
  }

  return {
    items,
    fields,
    tags: mergeTags(legacyTags, items),
    sections: sections.definitions(),
    report,
  };
}

/**
 * Follows the sheet's divider rows. A named divider (section name in the Tags column, no id)
 * starts a section that covers the items below it. Unnamed dividers were drawn two ways: a
 * black row before the DIGITAL places ended the last section, while light rows were spacers
 * inside a section. The export has no colours, so an unnamed divider ends the section only
 * when a place follows it.
 */
class SectionTracker {
  private readonly names: string[] = [];
  private current: string | null = null;
  private afterUnnamedDivider = false;

  readDivider(row: string[]): void {
    const name = cell(row, COLUMN.tags).trim();
    if (cell(row, COLUMN.id) !== "" || cell(row, COLUMN.name) !== "") return;
    if (!name) {
      this.afterUnnamedDivider = true;
      return;
    }
    if (!this.names.includes(name)) this.names.push(name);
    this.current = name;
    this.afterUnnamedDivider = false;
  }

  sectionsFor(item: Item): string[] {
    if (this.afterUnnamedDivider && item.kind === "place") this.current = null;
    this.afterUnnamedDivider = false;
    return this.current ? [this.current] : [];
  }

  definitions(): SectionDefinition[] {
    return this.names.map((name) => ({ name, description: "" }));
  }
}

function isItemRow(row: string[]): boolean {
  return /^\d+$/.test(cell(row, COLUMN.id)) && cell(row, COLUMN.name) !== "";
}

function migrateRow(row: string[], itemId: number, now: string, report: string[]): Item {
  const { name, contents, notes } = splitLegacyName(cell(row, COLUMN.name));
  const { volume, matter } = splitLegacyParents(cell(row, COLUMN.parents), name, report);
  const legacyNotes = cell(row, COLUMN.notes);
  const photo = cell(row, COLUMN.photo);

  return {
    id: itemId,
    name,
    kind: classifyKind(itemId, name),
    tags: parseLegacyTags(cell(row, COLUMN.tags)),
    sections: [],
    volume,
    matter,
    contents,
    notes: [notes, legacyNotes].filter(Boolean).join("\n"),
    photos: photo.startsWith("http") ? [photo] : [],
    fields: {
      prep1: isChecked(row, COLUMN.prep1),
      prep2: isChecked(row, COLUMN.prep2),
      prep4: isChecked(row, COLUMN.prep4),
      chg: cell(row, COLUMN.change).trim().toUpperCase() === "CHG",
    },
    updatedAt: now,
  };
}

/** "Folder (Yellow) pw/ papers, RC" -> name "Folder (Yellow)", contents "papers, RC". */
export function splitLegacyName(rawName: string): {
  name: string;
  contents: string;
  notes: string;
} {
  const [beforeNotes = "", ...noteParts] = rawName.split(";;");
  const [namePart = "", ...contentParts] = beforeNotes.split(/\s+pw\/\s*/);
  return {
    name: namePart.replace(/\s+/g, " ").trim(),
    contents: contentParts.join(" pw/ ").trim(),
    notes: noteParts.join(";;").trim(),
  };
}

/** Moves "<id>" matter references out of the parent text and repairs simple bracket mistakes. */
export function splitLegacyParents(
  rawParents: string,
  itemName: string,
  report: string[],
): { volume: string; matter: string } {
  const matterIds = [...rawParents.matchAll(/<\s*(\d+)\s*>/g)].map((match) => match[1]);
  const volumeText = rawParents.replace(/<\s*\d+\s*>/g, "").replace(/^[\s,]+|[\s,]+$/g, "");
  const matter = matterIds.join(", ");

  if (tryParsePlacement(volumeText).expression)
    return { volume: canonicalizePlacement(volumeText), matter };

  const repaired = repairBrackets(volumeText);
  if (tryParsePlacement(repaired).expression) {
    report.push(
      `Repaired placement of "${itemName}": "${volumeText}" -> "${canonicalizePlacement(repaired)}".`,
    );
    return { volume: canonicalizePlacement(repaired), matter };
  }

  report.push(
    `Could not parse placement of "${itemName}": "${volumeText}" (left as is, flagged in the app).`,
  );
  return { volume: volumeText, matter };
}

function repairBrackets(text: string): string {
  const opening = (text.match(/\[/g) ?? []).length;
  const closing = (text.match(/\]/g) ?? []).length;
  if (closing > opening) return "[".repeat(closing - opening) + text;
  if (opening > closing) return text + "]".repeat(opening - closing);
  return text;
}

/**
 * Kinds follow the original rules: UPPERCASE names were fixed volumes (places),
 * "All ... Except Explicit ..." / EEL entries were categories, the rest are items.
 */
export function classifyKind(itemId: number, name: string): ItemKind {
  if (itemId === ROOT_ITEM_ID) return "place";
  if (/^all\b/i.test(name) || /\bEEL\b/.test(name) || /except\s+expli/i.test(name))
    return "category";
  const letters = name.replace(/[^a-zA-Z]/g, "");
  if (letters.length >= 2 && letters === letters.toUpperCase()) return "place";
  return "item";
}

/** "Paragliding, Tech: Mobile" -> two tags; "Transportation: (Motorcycle, Manuals)" -> two sub tags. */
export function parseLegacyTags(rawTags: string): string[] {
  let remaining = rawTags.replace(/:(?=\S)/g, ": ").trim();
  const tags: string[] = [];

  for (const commaTag of COMMA_TAGS) {
    if (remaining.includes(commaTag)) {
      tags.push(commaTag);
      remaining = remaining.replace(commaTag, "");
    }
  }

  const groupPattern = /([^,(]+):\s*\(([^)]*)\)/g;
  for (const match of remaining.matchAll(groupPattern)) {
    const parent = (match[1] as string).trim();
    for (const child of (match[2] as string).split(",")) tags.push(`${parent}: ${child.trim()}`);
  }
  remaining = remaining.replace(groupPattern, "");

  for (const part of remaining.split(",")) if (part.trim()) tags.push(part.trim());
  return [...new Set(tags.filter(Boolean))];
}

function mergeTags(legacyTags: TagDefinition[], items: Item[]): TagDefinition[] {
  const tagsByName = new Map(legacyTags.filter((tag) => tag.name).map((tag) => [tag.name, tag]));
  for (const item of items) {
    for (const tag of item.tags)
      if (!tagsByName.has(tag)) tagsByName.set(tag, { name: tag, description: "" });
  }
  return [...tagsByName.values()].sort((first, second) => first.name.localeCompare(second.name));
}

function legacyFields(now: string): FieldDefinition[] {
  const checkbox = (key: string, label: string): FieldDefinition => ({
    key,
    label,
    type: "boolean",
    defaultValue: false,
    createdAt: now,
  });
  return [
    checkbox("prep1", "Prep1"),
    checkbox("prep2", "Prep2"),
    checkbox("prep4", "Prep4"),
    checkbox("chg", "CHG (legacy)"),
  ];
}

function isChecked(row: string[], column: number): boolean {
  return cell(row, column).toUpperCase() === "TRUE";
}

function cell(row: string[], column: number): string {
  return (row[column] ?? "").trim();
}

/** Reads the legacy Tags tab (CSV): A name, B description. */
export function parseLegacyTagRows(rows: string[][]): TagDefinition[] {
  return rows
    .slice(1)
    .map((row) => ({ name: cell(row, 0).replace(/:(?=\S)/g, ": "), description: cell(row, 1) }))
    .filter((tag) => tag.name && !tag.name.startsWith("Item Pull Rule") && !/^\d+$/.test(tag.name));
}
