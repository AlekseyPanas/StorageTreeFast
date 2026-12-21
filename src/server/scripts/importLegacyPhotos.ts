/**
 * One-time import of the photos the original sheet linked to. The app's Google access only
 * reaches files the app created, so the linked Drive photos are downloaded beforehand into a
 * folder (one file per photo, named by its Drive file id) and re-uploaded here as app photos.
 *
 *   npm run migrate:photos -- --dir downloaded-photos [--target json|google]
 *
 * Each imported link is replaced by the new photo id. Links without a downloaded file stay
 * as they are, so re-running after fetching the missing files picks up where it left off.
 */

import { readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import type { Item } from "../../shared/domain/item.ts";
import type { PhotoStore } from "../storage/ports.ts";
import { openStorageOfKind, readArguments, runScript } from "./scriptSupport.ts";

const MIME_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".heic": "image/heic",
  ".gif": "image/gif",
};

runScript(async () => {
  const args = readArguments({ dir: { type: "string" }, target: { type: "string" } });
  if (!args.dir)
    throw new Error("Usage: npm run migrate:photos -- --dir <folder> [--target json|google]");

  const downloadedFiles = await indexDownloadedFiles(args.dir);
  const storage = await openStorageOfKind(args.target);
  await storage.fields.load(); // item rows depend on the column definitions
  const items = await storage.items.load();

  const importer = new LegacyPhotoImporter(storage.photos, downloadedFiles);
  const updatedItems: Item[] = [];
  for (const item of items) updatedItems.push(await importer.importPhotosOf(item));
  await storage.items.save(updatedItems);

  console.log(
    `Imported ${importer.uploadedCount} photos into ${storage.description}; ` +
      `relinked ${importer.relinkedCount} item photo links.`,
  );
  if (importer.missing.length > 0) {
    console.log(`Left ${importer.missing.length} links unchanged (no downloaded file):`);
    for (const line of importer.missing) console.log(`  ${line}`);
  }
});

/** Maps Drive file id to the downloaded file's path. */
async function indexDownloadedFiles(directory: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const fileName of await readdir(directory)) {
    const extension = extname(fileName).toLowerCase();
    if (MIME_TYPES[extension])
      files.set(fileName.slice(0, -extension.length), join(directory, fileName));
  }
  return files;
}

/** Extracts the file id from links like https://drive.google.com/file/d/<id>/view. */
function driveFileIdOf(link: string): string | undefined {
  return link.match(/\/d\/([\w-]+)/)?.[1] ?? new URL(link).searchParams.get("id") ?? undefined;
}

class LegacyPhotoImporter {
  uploadedCount = 0;
  relinkedCount = 0;
  readonly missing: string[] = [];
  /** Drive file id to new photo id, so a photo shared by several items is uploaded once. */
  private readonly uploaded = new Map<string, string>();

  private readonly photos: PhotoStore;
  private readonly downloadedFiles: Map<string, string>;

  constructor(photos: PhotoStore, downloadedFiles: Map<string, string>) {
    this.photos = photos;
    this.downloadedFiles = downloadedFiles;
  }

  async importPhotosOf(item: Item): Promise<Item> {
    if (!item.photos.some((photo) => photo.startsWith("http"))) return item;
    const photos: string[] = [];
    for (const photo of item.photos) photos.push(await this.importLink(item, photo));
    return { ...item, photos };
  }

  private async importLink(item: Item, photo: string): Promise<string> {
    if (!photo.startsWith("http")) return photo;
    const driveFileId = driveFileIdOf(photo);
    const filePath = driveFileId ? this.downloadedFiles.get(driveFileId) : undefined;
    if (!driveFileId || !filePath) {
      this.missing.push(`#${item.id} ${item.name}: ${photo}`);
      return photo;
    }

    let photoId = this.uploaded.get(driveFileId);
    if (!photoId) {
      const extension = extname(filePath).toLowerCase();
      photoId = await this.photos.save({
        bytes: await readFile(filePath),
        mimeType: MIME_TYPES[extension] ?? "image/jpeg",
        fileName: `item-${item.id}${extension}`,
      });
      this.uploaded.set(driveFileId, photoId);
      this.uploadedCount += 1;
    }
    this.relinkedCount += 1;
    return photoId;
  }
}
