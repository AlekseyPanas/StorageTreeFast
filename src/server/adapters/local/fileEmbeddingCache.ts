import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { EmbeddingCache } from "../../search/embeddingModel.ts";

/**
 * Embedding vectors cached in a local JSON file. Vectors are derived data, so
 * they live next to the app rather than in the human readable spreadsheet.
 */
export class FileEmbeddingCache implements EmbeddingCache {
  private readonly filePath: string;
  private entries: Record<string, number[]> = {};
  private dirty = false;

  private constructor(filePath: string) {
    this.filePath = filePath;
  }

  static async open(filePath: string): Promise<FileEmbeddingCache> {
    const cache = new FileEmbeddingCache(filePath);
    try {
      cache.entries = JSON.parse(await readFile(filePath, "utf8")) as Record<string, number[]>;
    } catch {
      cache.entries = {};
    }
    return cache;
  }

  get(modelId: string, contentHash: string): number[] | undefined {
    return this.entries[`${modelId}|${contentHash}`];
  }

  set(modelId: string, contentHash: string, vector: number[]): void {
    this.entries[`${modelId}|${contentHash}`] = vector;
    this.dirty = true;
  }

  async flush(): Promise<void> {
    if (!this.dirty) return;
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, JSON.stringify(this.entries));
    this.dirty = false;
  }
}
