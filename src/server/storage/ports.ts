/**
 * Storage ports. The app keeps its working state in memory and persists through
 * these interfaces, so the backing store (Google Sheets today, anything else
 * later) can be swapped by writing one new StorageBackend implementation.
 */

import type {
  FieldDefinition,
  Item,
  SectionDefinition,
  TagDefinition,
} from "../../shared/domain/item.ts";
import type {
  ChatMessage,
  Conversation,
  FeatureRequest,
  HistoryEntry,
  Proposal,
} from "../../shared/domain/records.ts";

/** A table persisted as a whole: save() replaces every stored record. */
export interface SnapshotTable<RecordType> {
  load(): Promise<RecordType[]>;
  save(records: RecordType[]): Promise<void>;
}

/** A table that only ever grows: records are appended, never rewritten. */
export interface AppendOnlyTable<RecordType> {
  load(): Promise<RecordType[]>;
  append(records: RecordType[]): Promise<void>;
}

export interface StoredPhoto {
  bytes: Buffer;
  mimeType: string;
}

export interface PhotoStore {
  /** Stores the photo and returns its photo id. */
  save(photo: StoredPhoto & { fileName: string }): Promise<string>;
  read(photoId: string): Promise<StoredPhoto>;
}

export interface StorageBackend {
  /** Human readable description, e.g. "Google Sheet 'StorageTree DB'". */
  readonly description: string;
  readonly items: SnapshotTable<Item>;
  readonly fields: SnapshotTable<FieldDefinition>;
  readonly tags: SnapshotTable<TagDefinition>;
  /** In display order. */
  readonly sections: SnapshotTable<SectionDefinition>;
  readonly proposals: SnapshotTable<Proposal>;
  readonly conversations: SnapshotTable<Conversation>;
  readonly featureRequests: SnapshotTable<FeatureRequest>;
  readonly messages: AppendOnlyTable<ChatMessage>;
  readonly history: AppendOnlyTable<HistoryEntry>;
  readonly photos: PhotoStore;
}
