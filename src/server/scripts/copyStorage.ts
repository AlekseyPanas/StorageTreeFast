/**
 * Copies everything from one storage backend to another, photos included.
 *
 *   npm run storage:copy -- --from json --to google [--force]
 */

import type { Item } from "../../shared/domain/item.ts";
import type { StorageBackend } from "../storage/ports.ts";
import { openStorageOfKind, readArguments, runScript } from "./scriptSupport.ts";

runScript(async () => {
  const args = readArguments({
    from: { type: "string" },
    to: { type: "string" },
    force: { type: "boolean" },
  });
  if (!args.from || !args.to || args.from === args.to) {
    throw new Error("Usage: npm run storage:copy -- --from json --to google");
  }

  const source = await openStorageOfKind(args.from);
  const target = await openStorageOfKind(args.to);
  const targetItems = await target.items.load();
  if (targetItems.length > 0 && !args.force) {
    throw new Error(
      `${target.description} already has ${targetItems.length} items. Re-run with --force to overwrite.`,
    );
  }

  const items = await copyPhotos(await source.items.load(), source, target);
  await target.fields.save(await source.fields.load());
  await target.tags.save(await source.tags.load());
  await target.sections.save(await source.sections.load());
  await target.items.save(items);
  await target.proposals.save(await source.proposals.load());
  await target.conversations.save(await source.conversations.load());
  await target.featureRequests.save(await source.featureRequests.load());
  await target.messages.append(await source.messages.load());
  await target.history.append(await source.history.load());

  console.log(`Copied ${items.length} items from ${source.description} to ${target.description}.`);
});

/** Re-uploads app photos to the target store and rewrites item references. Legacy URLs are kept. */
async function copyPhotos(
  items: Item[],
  source: StorageBackend,
  target: StorageBackend,
): Promise<Item[]> {
  const copiedIds = new Map<string, string>();
  const copyOne = async (photoId: string): Promise<string> => {
    if (photoId.startsWith("http")) return photoId;
    const existing = copiedIds.get(photoId);
    if (existing) return existing;

    const photo = await source.photos.read(photoId);
    const newId = await target.photos.save({ ...photo, fileName: photoId });
    copiedIds.set(photoId, newId);
    return newId;
  };

  const result: Item[] = [];
  for (const item of items) {
    const photos: string[] = [];
    for (const photoId of item.photos) photos.push(await copyOne(photoId));
    result.push({ ...item, photos });
  }
  if (copiedIds.size > 0) console.log(`Copied ${copiedIds.size} photos.`);
  return result;
}
