/**
 * Row codecs translate records to spreadsheet rows and back. The layout aims to
 * be readable by a person opening the sheet: plain columns, readable placement
 * text, JSON only where a structure genuinely needs it.
 */

import type {
  FieldDefinition,
  FieldValue,
  Item,
  SectionDefinition,
  TagDefinition,
} from "../../../shared/domain/item.ts";
import { formatPlacement, tryParsePlacement } from "../../../shared/domain/placementSyntax.ts";
import type {
  ChatMessage,
  Conversation,
  FeatureRequest,
  HistoryEntry,
  Proposal,
} from "../../../shared/domain/records.ts";
import type { CellValue } from "./googleApiClient.ts";

/** Sheets refuses cells longer than 50,000 characters; long JSON spills into extra columns. */
const MAX_CELL_LENGTH = 45_000;
const LONG_TEXT_COLUMNS = 4;
const LIST_SEPARATOR = "; ";

export interface RowCodec<RecordType> {
  /** Header row; may depend on the records (e.g. one column per custom field). */
  headers(records: RecordType[]): string[];
  /** Encodes the full snapshot, which lets codecs add computed, read-only columns. */
  toRows(records: RecordType[]): CellValue[][];
  fromRow(row: CellReader): RecordType | null;
}

/** Reads one data row by header name. */
export class CellReader {
  private readonly valuesByHeader: Map<string, unknown>;

  constructor(headers: string[], row: unknown[]) {
    this.valuesByHeader = new Map(headers.map((header, index) => [header, row[index]]));
  }

  headers(): string[] {
    return [...this.valuesByHeader.keys()];
  }

  raw(header: string): unknown {
    return this.valuesByHeader.get(header);
  }

  text(header: string): string {
    const value = this.valuesByHeader.get(header);
    return value === undefined || value === null ? "" : String(value);
  }

  number(header: string): number {
    return Number(this.text(header));
  }

  boolean(header: string): boolean {
    const value = this.valuesByHeader.get(header);
    return value === true || String(value).toUpperCase() === "TRUE";
  }

  list(header: string): string[] {
    return this.text(header)
      .split(";")
      .map((entry) => entry.trim())
      .filter(Boolean);
  }

  /** Joins a JSON value that may have been split over several columns. */
  json<ValueType>(header: string, fallback: ValueType): ValueType {
    const text = longTextHeaders(header)
      .map((columnHeader) => this.text(columnHeader))
      .join("");
    if (!text) return fallback;
    try {
      return JSON.parse(text) as ValueType;
    } catch {
      return fallback;
    }
  }
}

function longTextHeaders(header: string): string[] {
  return [
    header,
    ...Array.from({ length: LONG_TEXT_COLUMNS - 1 }, (_, index) => `${header} (${index + 2})`),
  ];
}

function splitLongText(text: string): string[] {
  if (text.length > MAX_CELL_LENGTH * LONG_TEXT_COLUMNS) {
    throw new Error(`Value too large to store in the sheet (${text.length} characters)`);
  }
  return Array.from({ length: LONG_TEXT_COLUMNS }, (_, index) =>
    text.slice(index * MAX_CELL_LENGTH, (index + 1) * MAX_CELL_LENGTH),
  );
}

/** A codec defined by a fixed column list. Long JSON columns expand into several cells. */
interface ColumnSpec<RecordType> {
  header: string;
  write(record: RecordType): CellValue;
  longJson?: boolean;
}

class ColumnListCodec<RecordType> implements RowCodec<RecordType> {
  private readonly columns: ColumnSpec<RecordType>[];
  private readonly read: (row: CellReader) => RecordType | null;

  constructor(columns: ColumnSpec<RecordType>[], read: (row: CellReader) => RecordType | null) {
    this.columns = columns;
    this.read = read;
  }

  headers(): string[] {
    return this.columns.flatMap((column) =>
      column.longJson ? longTextHeaders(column.header) : [column.header],
    );
  }

  toRows(records: RecordType[]): CellValue[][] {
    return records.map((record) =>
      this.columns.flatMap((column) => {
        const value = column.write(record);
        return column.longJson ? splitLongText(String(value)) : [value];
      }),
    );
  }

  fromRow(row: CellReader): RecordType | null {
    return this.read(row);
  }
}

// ---- items ----------------------------------------------------------------

const ITEM_COLUMNS = {
  id: "ID",
  name: "Name",
  kind: "Kind",
  placementNames: "Placement (read only)",
  volume: "Volume Parents",
  matter: "Matter Parents",
  tags: "Tags",
  sections: "Sections",
  contents: "Probably Contains",
  notes: "Notes",
  photos: "Photos",
  updatedAt: "Updated",
} as const;

/**
/** Columns written by earlier versions; ignored until the next save rewrites the header row. */
const RETIRED_HEADERS = ["Location (read only)"];

/**
 * Items codec. One column per custom field follows the fixed columns, headed by
 * the field key. "Placement (read only)" renders the volume parents by name so
 * the sheet reads naturally; it is ignored when loading.
 */
export class ItemRowCodec implements RowCodec<Item> {
  private readonly fieldDefinitions: () => FieldDefinition[];

  constructor(fieldDefinitions: () => FieldDefinition[]) {
    this.fieldDefinitions = fieldDefinitions;
  }

  headers(records: Item[]): string[] {
    return [...Object.values(ITEM_COLUMNS), ...this.fieldKeys(records)];
  }

  toRows(records: Item[]): CellValue[][] {
    const namesById = new Map(records.map((item) => [item.id, item.name]));
    const fieldKeys = this.fieldKeys(records);
    const sorted = [...records].sort((first, second) => first.id - second.id);

    return sorted.map((item) => [
      item.id,
      item.name,
      item.kind,
      readablePlacement(item.volume, namesById),
      item.volume,
      item.matter,
      item.tags.join(LIST_SEPARATOR),
      item.sections.join(LIST_SEPARATOR),
      item.contents,
      item.notes,
      item.photos.join(LIST_SEPARATOR),
      item.updatedAt,
      ...fieldKeys.map((key) => encodeFieldValue(item.fields[key] ?? null)),
    ]);
  }

  fromRow(row: CellReader): Item | null {
    const idText = row.text(ITEM_COLUMNS.id).trim();
    if (!idText) return null;

    const fixedHeaders = new Set<string>([...Object.values(ITEM_COLUMNS), ...RETIRED_HEADERS]);
    const definitions = new Map(this.fieldDefinitions().map((field) => [field.key, field]));
    const fields: Record<string, FieldValue> = {};
    for (const header of row.headers()) {
      if (fixedHeaders.has(header) || !header) continue;
      fields[header] = decodeFieldValue(row.raw(header), definitions.get(header));
    }

    return {
      id: Number(idText),
      name: row.text(ITEM_COLUMNS.name),
      kind: (row.text(ITEM_COLUMNS.kind) || "item") as Item["kind"],
      volume: row.text(ITEM_COLUMNS.volume),
      matter: row.text(ITEM_COLUMNS.matter),
      tags: row.list(ITEM_COLUMNS.tags),
      sections: row.list(ITEM_COLUMNS.sections),
      contents: row.text(ITEM_COLUMNS.contents),
      notes: row.text(ITEM_COLUMNS.notes),
      photos: row.list(ITEM_COLUMNS.photos),
      updatedAt: row.text(ITEM_COLUMNS.updatedAt),
      fields,
    };
  }

  /** Defined fields first, in definition order, then any stray keys found on items. */
  private fieldKeys(records: Item[]): string[] {
    const keys = this.fieldDefinitions().map((field) => field.key);
    for (const item of records) {
      for (const key of Object.keys(item.fields)) if (!keys.includes(key)) keys.push(key);
    }
    return keys;
  }
}

function readablePlacement(volume: string, namesById: Map<number, string>): string {
  const parsed = tryParsePlacement(volume);
  if (!parsed.expression) return volume;
  return formatPlacement(parsed.expression, (itemId) => namesById.get(itemId) ?? `#${itemId}`);
}

function encodeFieldValue(value: FieldValue): CellValue {
  return value === null ? "" : value;
}

function decodeFieldValue(raw: unknown, definition: FieldDefinition | undefined): FieldValue {
  if (raw === undefined || raw === null || raw === "") {
    return definition?.type === "text" ? "" : (definition?.defaultValue ?? null);
  }
  switch (definition?.type) {
    case "boolean":
      return raw === true || String(raw).toUpperCase() === "TRUE";
    case "number":
      return Number(raw);
    default:
      return String(raw);
  }
}

// ---- other tables ---------------------------------------------------------

export const fieldCodec = new ColumnListCodec<FieldDefinition>(
  [
    { header: "Key", write: (field) => field.key },
    { header: "Label", write: (field) => field.label },
    { header: "Type", write: (field) => field.type },
    { header: "Default", write: (field) => JSON.stringify(field.defaultValue) },
    { header: "Created", write: (field) => field.createdAt },
  ],
  (row) =>
    row.text("Key")
      ? {
          key: row.text("Key"),
          label: row.text("Label"),
          type: row.text("Type") as FieldDefinition["type"],
          defaultValue: row.json<FieldValue>("Default", null),
          createdAt: row.text("Created"),
        }
      : null,
);

/** Sections in display order: the row order is the order of the table's segments. */
export const sectionCodec = new ColumnListCodec<SectionDefinition>(
  [
    { header: "Section", write: (section) => section.name },
    { header: "Description", write: (section) => section.description },
  ],
  (row) =>
    row.text("Section")
      ? { name: row.text("Section"), description: row.text("Description") }
      : null,
);

export const tagCodec = new ColumnListCodec<TagDefinition>(
  [
    { header: "Tag", write: (tag) => tag.name },
    { header: "Description", write: (tag) => tag.description },
  ],
  (row) =>
    row.text("Tag") ? { name: row.text("Tag"), description: row.text("Description") } : null,
);

export const proposalCodec = new ColumnListCodec<Proposal>(
  [
    { header: "ID", write: (proposal) => proposal.id },
    { header: "Status", write: (proposal) => proposal.status },
    { header: "Summary", write: (proposal) => proposal.summary },
    { header: "Reason", write: (proposal) => proposal.reason },
    { header: "Conversation", write: (proposal) => proposal.conversationId },
    { header: "Created", write: (proposal) => proposal.createdAt },
    { header: "Resolved", write: (proposal) => proposal.resolvedAt },
    { header: "Resolution Note", write: (proposal) => proposal.resolutionNote },
    {
      header: "Operation JSON",
      write: (proposal) => JSON.stringify(proposal.operation),
      longJson: true,
    },
    {
      header: "Original Operation JSON",
      write: (proposal) => JSON.stringify(proposal.originalOperation),
    },
  ],
  (row) =>
    row.text("ID")
      ? {
          id: row.text("ID"),
          status: row.text("Status") as Proposal["status"],
          summary: row.text("Summary"),
          reason: row.text("Reason"),
          conversationId: row.text("Conversation"),
          createdAt: row.text("Created"),
          resolvedAt: row.text("Resolved"),
          resolutionNote: row.text("Resolution Note"),
          operation: row.json("Operation JSON", null as unknown as Proposal["operation"]),
          originalOperation: row.json("Original Operation JSON", null),
        }
      : null,
);

export const conversationCodec = new ColumnListCodec<Conversation>(
  [
    { header: "ID", write: (conversation) => conversation.id },
    { header: "Title", write: (conversation) => conversation.title },
    { header: "Created", write: (conversation) => conversation.createdAt },
    { header: "Updated", write: (conversation) => conversation.updatedAt },
  ],
  (row) =>
    row.text("ID")
      ? {
          id: row.text("ID"),
          title: row.text("Title"),
          createdAt: row.text("Created"),
          updatedAt: row.text("Updated"),
        }
      : null,
);

export const messageCodec = new ColumnListCodec<ChatMessage>(
  [
    { header: "ID", write: (message) => message.id },
    { header: "Conversation", write: (message) => message.conversationId },
    { header: "Sequence", write: (message) => message.sequence },
    { header: "Role", write: (message) => message.role },
    { header: "Visible", write: (message) => message.visible },
    { header: "Created", write: (message) => message.createdAt },
    { header: "Text", write: (message) => readableText(message).slice(0, MAX_CELL_LENGTH) },
    { header: "Blocks JSON", write: (message) => JSON.stringify(message.blocks), longJson: true },
    {
      header: "Provider Payload JSON",
      write: (message) => JSON.stringify(message.providerPayload ?? null),
      longJson: true,
    },
  ],
  (row) =>
    row.text("ID")
      ? {
          id: row.text("ID"),
          conversationId: row.text("Conversation"),
          sequence: row.number("Sequence"),
          role: row.text("Role") as ChatMessage["role"],
          visible: row.boolean("Visible"),
          createdAt: row.text("Created"),
          blocks: row.json("Blocks JSON", []),
          providerPayload: row.json("Provider Payload JSON", null),
        }
      : null,
);

function readableText(message: ChatMessage): string {
  return message.blocks
    .map((block) => {
      if (block.type === "text") return block.text;
      if (block.type === "image") return `[photo ${block.photoId}]`;
      if (block.type === "tool_call") return `[tool ${block.toolName}]`;
      return `[tool result]`;
    })
    .join("\n");
}

export const featureRequestCodec = new ColumnListCodec<FeatureRequest>(
  [
    { header: "ID", write: (request) => request.id },
    { header: "Status", write: (request) => request.status },
    { header: "Title", write: (request) => request.title },
    { header: "Request", write: (request) => request.request.slice(0, MAX_CELL_LENGTH) },
    { header: "Context", write: (request) => request.context.slice(0, MAX_CELL_LENGTH) },
    { header: "Conversation", write: (request) => request.conversationId },
    { header: "Created", write: (request) => request.createdAt },
  ],
  (row) =>
    row.text("ID")
      ? {
          id: row.text("ID"),
          status: row.text("Status") as FeatureRequest["status"],
          title: row.text("Title"),
          request: row.text("Request"),
          context: row.text("Context"),
          conversationId: row.text("Conversation"),
          createdAt: row.text("Created"),
        }
      : null,
);

export const historyCodec = new ColumnListCodec<HistoryEntry>(
  [
    { header: "ID", write: (entry) => entry.id },
    { header: "Time", write: (entry) => entry.timestamp },
    { header: "Source", write: (entry) => entry.source },
    { header: "Summary", write: (entry) => entry.summary },
    { header: "Operation JSON", write: (entry) => JSON.stringify(entry.operation), longJson: true },
    { header: "Before JSON", write: (entry) => entry.before, longJson: true },
  ],
  (row) =>
    row.text("ID")
      ? {
          id: row.text("ID"),
          timestamp: row.text("Time"),
          source: row.text("Source") as HistoryEntry["source"],
          summary: row.text("Summary"),
          operation: row.json("Operation JSON", null as unknown as HistoryEntry["operation"]),
          before: longTextHeaders("Before JSON")
            .map((header) => row.text(header))
            .join(""),
        }
      : null,
);
