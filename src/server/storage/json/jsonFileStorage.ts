import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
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

/** One JSON file per table. Writes go to a temp file first so a crash never corrupts data. */
class JsonFileTable<RecordType> implements SnapshotTable<RecordType>, AppendOnlyTable<RecordType> {
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  async load(): Promise<RecordType[]> {
    try {
      return JSON.parse(await readFile(this.filePath, "utf8")) as RecordType[];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  async save(records: RecordType[]): Promise<void> {
    const temporaryPath = `${this.filePath}.${process.pid}.tmp`;
    await writeFile(temporaryPath, JSON.stringify(records, null, 2));
    await rename(temporaryPath, this.filePath);
  }

  async append(records: RecordType[]): Promise<void> {
    await this.save([...(await this.load()), ...records]);
  }
}

const MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/heic": ".heic",
};

class LocalPhotoStore implements PhotoStore {
  private readonly directory: string;

  constructor(directory: string) {
    this.directory = directory;
  }

  async save(photo: StoredPhoto & { fileName: string }): Promise<string> {
    const extension = MIME_EXTENSIONS[photo.mimeType] ?? (extname(photo.fileName) || ".jpg");
    const photoId = `local-${randomUUID()}${extension}`;
    await writeFile(join(this.directory, photoId), photo.bytes);
    return photoId;
  }

  async read(photoId: string): Promise<StoredPhoto> {
    if (!/^local-[\w-]+\.\w+$/.test(photoId)) throw new Error(`Not a local photo id: ${photoId}`);
    const bytes = await readFile(join(this.directory, photoId));
    const mimeType =
      Object.entries(MIME_EXTENSIONS).find(([, extension]) => photoId.endsWith(extension))?.[0] ??
      "image/jpeg";
    return { bytes, mimeType };
  }
}

/** Storage in plain JSON files under a directory. Used offline, in tests and before Google is set up. */
export class JsonFileStorage implements StorageBackend {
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

  private constructor(directory: string) {
    const table = <RecordType>(name: string) =>
      new JsonFileTable<RecordType>(join(directory, `${name}.json`));
    this.description = `local JSON files in ${directory}`;
    this.items = table<Item>("items");
    this.fields = table<FieldDefinition>("fields");
    this.tags = table<TagDefinition>("tags");
    this.sections = table<SectionDefinition>("sections");
    this.proposals = table<Proposal>("proposals");
    this.conversations = table<Conversation>("conversations");
    this.featureRequests = table<FeatureRequest>("feature-requests");
    this.messages = table<ChatMessage>("messages");
    this.history = table<HistoryEntry>("history");
    this.photos = new LocalPhotoStore(join(directory, "photos"));
  }

  static async open(directory: string): Promise<JsonFileStorage> {
    await mkdir(join(directory, "photos"), { recursive: true });
    return new JsonFileStorage(directory);
  }
}
