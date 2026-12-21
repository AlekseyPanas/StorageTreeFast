import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  FieldDefinition,
  Item,
  SectionDefinition,
  TagDefinition,
} from "../../../shared/domain/item.ts";
import type {
  ChatMessage,
  Conversation,
  FeatureRequest,
  HistoryEntry,
  Proposal,
} from "../../../shared/domain/records.ts";
import type {
  AppendOnlyTable,
  PhotoStore,
  SnapshotTable,
  StorageBackend,
  StoredPhoto,
} from "../ports.ts";
import type { GoogleApiClient } from "./googleApiClient.ts";
import {
  CellReader,
  conversationCodec,
  featureRequestCodec,
  fieldCodec,
  historyCodec,
  ItemRowCodec,
  messageCodec,
  proposalCodec,
  type RowCodec,
  sectionCodec,
  tagCodec,
} from "./sheetCodecs.ts";

/** Tab names in the app's database spreadsheet. */
export const SHEET_TABS = {
  items: "Items",
  fields: "Columns",
  tags: "Tags",
  sections: "Sections",
  proposals: "AI Proposals",
  conversations: "Chats",
  messages: "Chat Messages",
  featureRequests: "Feature Requests",
  history: "History",
} as const;

export interface GoogleStorageLocation {
  spreadsheetId: string;
  photoFolderId: string;
}

/** Reads and writes one tab through a row codec. Supports both snapshot and append usage. */
class SheetTable<RecordType> implements SnapshotTable<RecordType>, AppendOnlyTable<RecordType> {
  private readonly api: GoogleApiClient;
  private readonly spreadsheetId: string;
  private readonly tab: string;
  private readonly codec: RowCodec<RecordType>;
  private hasHeader: boolean | null = null;

  constructor(
    api: GoogleApiClient,
    spreadsheetId: string,
    tab: string,
    codec: RowCodec<RecordType>,
  ) {
    this.api = api;
    this.spreadsheetId = spreadsheetId;
    this.tab = tab;
    this.codec = codec;
  }

  async load(): Promise<RecordType[]> {
    const [headerRow, ...dataRows] = await this.api.readValues(this.spreadsheetId, this.tab);
    this.hasHeader = Boolean(headerRow && headerRow.length > 0);
    if (!headerRow) return [];

    const headers = headerRow.map((cell) => String(cell ?? "").trim());
    return dataRows
      .map((row) => this.codec.fromRow(new CellReader(headers, row)))
      .filter((record): record is RecordType => record !== null);
  }

  async save(records: RecordType[]): Promise<void> {
    const rows = [this.codec.headers(records), ...this.codec.toRows(records)];
    await this.api.replaceValues(this.spreadsheetId, this.tab, rows);
    this.hasHeader = true;
  }

  async append(records: RecordType[]): Promise<void> {
    if (this.hasHeader === null) await this.load();
    const rows = this.codec.toRows(records);
    if (!this.hasHeader) rows.unshift(this.codec.headers(records));
    await this.api.appendValues(this.spreadsheetId, this.tab, rows);
    this.hasHeader = true;
  }
}

/** Photos in a Drive folder, with a local cache so thumbnails load fast on the phone. */
class DrivePhotoStore implements PhotoStore {
  private readonly api: GoogleApiClient;
  private readonly folderId: string;
  private readonly cacheDirectory: string;

  constructor(api: GoogleApiClient, folderId: string, cacheDirectory: string) {
    this.api = api;
    this.folderId = folderId;
    this.cacheDirectory = cacheDirectory;
  }

  async save(photo: StoredPhoto & { fileName: string }): Promise<string> {
    const fileId = await this.api.uploadFile(
      this.folderId,
      photo.fileName,
      photo.mimeType,
      photo.bytes,
    );
    const photoId = `drive-${fileId}`;
    await this.writeCache(photoId, photo);
    return photoId;
  }

  async read(photoId: string): Promise<StoredPhoto> {
    // Validate before the id is used in any file path.
    const match = /^drive-([\w-]+)$/.exec(photoId);
    if (!match) throw new Error(`Not a Drive photo id: ${photoId}`);

    const cached = await this.readCache(photoId);
    if (cached) return cached;

    const photo = await this.api.downloadFile(match[1] as string);
    await this.writeCache(photoId, photo);
    return photo;
  }

  private async readCache(photoId: string): Promise<StoredPhoto | null> {
    try {
      const metadata = JSON.parse(
        await readFile(join(this.cacheDirectory, `${photoId}.json`), "utf8"),
      ) as {
        mimeType: string;
      };
      return {
        bytes: await readFile(join(this.cacheDirectory, photoId)),
        mimeType: metadata.mimeType,
      };
    } catch {
      return null;
    }
  }

  private async writeCache(photoId: string, photo: StoredPhoto): Promise<void> {
    await mkdir(this.cacheDirectory, { recursive: true });
    await writeFile(join(this.cacheDirectory, photoId), photo.bytes);
    await writeFile(
      join(this.cacheDirectory, `${photoId}.json`),
      JSON.stringify({ mimeType: photo.mimeType }),
    );
  }
}

/** The app's database: one Google Sheet with a tab per table, plus a Drive folder of photos. */
export class GoogleSheetsStorage implements StorageBackend {
  readonly description: string;
  readonly items: SnapshotTable<Item>;
  readonly fields: SnapshotTable<FieldDefinition>;
  readonly tags: SnapshotTable<TagDefinition>;
  readonly sections: SnapshotTable<SectionDefinition>;
  readonly proposals: SnapshotTable<Proposal>;
  readonly conversations: SnapshotTable<Conversation>;
  readonly featureRequests: SnapshotTable<FeatureRequest>;
  readonly messages: AppendOnlyTable<ChatMessage>;
  readonly history: AppendOnlyTable<HistoryEntry>;
  readonly photos: PhotoStore;

  /** Item columns depend on field definitions, so the latest known definitions are kept here. */
  private knownFields: FieldDefinition[] = [];

  private constructor(
    api: GoogleApiClient,
    location: GoogleStorageLocation,
    photoCacheDirectory: string,
  ) {
    const { spreadsheetId } = location;
    this.description = `Google Sheet https://docs.google.com/spreadsheets/d/${spreadsheetId}`;

    const fieldTable = new SheetTable(api, spreadsheetId, SHEET_TABS.fields, fieldCodec);
    this.fields = {
      load: async () => (this.knownFields = await fieldTable.load()),
      save: async (records) => {
        this.knownFields = records;
        await fieldTable.save(records);
      },
    };

    this.items = new SheetTable(
      api,
      spreadsheetId,
      SHEET_TABS.items,
      new ItemRowCodec(() => this.knownFields),
    );
    this.tags = new SheetTable(api, spreadsheetId, SHEET_TABS.tags, tagCodec);
    this.sections = new SheetTable(api, spreadsheetId, SHEET_TABS.sections, sectionCodec);
    this.proposals = new SheetTable(api, spreadsheetId, SHEET_TABS.proposals, proposalCodec);
    this.conversations = new SheetTable(
      api,
      spreadsheetId,
      SHEET_TABS.conversations,
      conversationCodec,
    );
    this.featureRequests = new SheetTable(
      api,
      spreadsheetId,
      SHEET_TABS.featureRequests,
      featureRequestCodec,
    );
    this.messages = new SheetTable(api, spreadsheetId, SHEET_TABS.messages, messageCodec);
    this.history = new SheetTable(api, spreadsheetId, SHEET_TABS.history, historyCodec);
    this.photos = new DrivePhotoStore(api, location.photoFolderId, photoCacheDirectory);
  }

  /** Opens the storage, adding any tabs that are missing (e.g. after an app upgrade). */
  static async open(
    api: GoogleApiClient,
    location: GoogleStorageLocation,
    photoCacheDirectory: string,
  ): Promise<GoogleSheetsStorage> {
    const existingTabs = new Set(await api.listTabs(location.spreadsheetId));
    for (const tab of Object.values(SHEET_TABS)) {
      if (!existingTabs.has(tab)) await api.addTab(location.spreadsheetId, tab);
    }
    return new GoogleSheetsStorage(api, location, photoCacheDirectory);
  }
}
