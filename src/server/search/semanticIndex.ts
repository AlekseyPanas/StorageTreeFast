import { createHash } from "node:crypto";
import type { Item, ItemId } from "../../shared/domain/item.ts";
import { cosineSimilarity, type EmbeddingCache, type EmbeddingModel } from "./embeddingModel.ts";

const EMBEDDING_BATCH_SIZE = 64;
const QUERY_CACHE_LIMIT = 200;

export interface SemanticHit {
  itemId: ItemId;
  similarity: number;
}

/**
 * Meaning-based index: one vector per item, built from its name, contents and
 * tags (not its location, so "closet" finds closet-like things rather than
 * everything stored in a closet).
 */
export class SemanticIndex {
  private readonly model: EmbeddingModel;
  private readonly cache: EmbeddingCache;
  private vectors = new Map<ItemId, number[]>();
  private readonly queryVectors = new Map<string, number[]>();
  private available = false;
  private syncInProgress: Promise<void> | null = null;
  /** Newest items waiting for the running sync to finish; older waiting snapshots are dropped. */
  private queuedItems: Item[] | null = null;

  constructor(model: EmbeddingModel, cache: EmbeddingCache) {
    this.model = model;
    this.cache = cache;
  }

  isReady(): boolean {
    return this.available && this.vectors.size > 0;
  }

  /**
   * Embeds any items whose text changed. A burst of calls while a sync runs
   * collapses into a single follow-up sync of the newest items.
   */
  async sync(items: Item[]): Promise<void> {
    if (this.syncInProgress) {
      this.queuedItems = items;
      return this.syncInProgress;
    }
    this.syncInProgress = (async () => {
      try {
        let next: Item[] | null = items;
        while (next) {
          this.queuedItems = null;
          await this.syncNow(next);
          next = this.queuedItems;
        }
      } finally {
        this.syncInProgress = null;
      }
    })();
    return this.syncInProgress;
  }

  async search(query: string): Promise<SemanticHit[]> {
    if (!this.isReady()) return [];

    const queryVector = await this.queryVector(query);
    const hits: SemanticHit[] = [];
    for (const [itemId, vector] of this.vectors) {
      hits.push({ itemId, similarity: cosineSimilarity(queryVector, vector) });
    }
    return hits.sort((first, second) => second.similarity - first.similarity);
  }

  private async syncNow(items: Item[]): Promise<void> {
    this.available = await this.model.isAvailable();
    if (!this.available) return;

    const nextVectors = new Map<ItemId, number[]>();
    const missing: { itemId: ItemId; text: string; hash: string }[] = [];

    for (const item of items) {
      const text = embeddingText(item);
      const hash = contentHash(text);
      const cached = this.cache.get(this.model.modelId, hash);
      if (cached) nextVectors.set(item.id, cached);
      else missing.push({ itemId: item.id, text, hash });
    }

    for (let start = 0; start < missing.length; start += EMBEDDING_BATCH_SIZE) {
      const batch = missing.slice(start, start + EMBEDDING_BATCH_SIZE);
      const vectors = await this.model.embedDocuments(batch.map((entry) => entry.text));
      batch.forEach((entry, index) => {
        const vector = vectors[index] as number[];
        nextVectors.set(entry.itemId, vector);
        this.cache.set(this.model.modelId, entry.hash, vector);
      });
    }

    this.vectors = nextVectors;
    if (missing.length > 0) await this.cache.flush();
  }

  private async queryVector(query: string): Promise<number[]> {
    const normalizedQuery = query.trim().toLowerCase();
    const cached = this.queryVectors.get(normalizedQuery);
    if (cached) return cached;

    const vector = await this.model.embedQuery(normalizedQuery);
    if (this.queryVectors.size >= QUERY_CACHE_LIMIT) {
      const oldestKey = this.queryVectors.keys().next().value as string;
      this.queryVectors.delete(oldestKey);
    }
    this.queryVectors.set(normalizedQuery, vector);
    return vector;
  }
}

export function embeddingText(item: Item): string {
  const parts = [item.name];
  if (item.contents) parts.push(`contains: ${item.contents}`);
  if (item.tags.length > 0) parts.push(`tags: ${item.tags.join(", ")}`);
  return parts.join(". ");
}

function contentHash(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 32);
}
