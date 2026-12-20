/**
 * Port for any text embedding model. Documents and queries are embedded
 * separately because many models use different instructions for each.
 */
export interface EmbeddingModel {
  /** Identifies the model; cached vectors are only reused for the same id. */
  readonly modelId: string;
  embedDocuments(texts: string[]): Promise<number[][]>;
  embedQuery(text: string): Promise<number[]>;
  /** Cheap reachability check so the app can degrade to keyword search. */
  isAvailable(): Promise<boolean>;
}

/** Persistent cache of document vectors keyed by content hash. */
export interface EmbeddingCache {
  get(modelId: string, contentHash: string): number[] | undefined;
  set(modelId: string, contentHash: string, vector: number[]): void;
  flush(): Promise<void>;
}

export function cosineSimilarity(first: number[], second: number[]): number {
  let dotProduct = 0;
  let firstMagnitude = 0;
  let secondMagnitude = 0;
  for (let index = 0; index < first.length; index++) {
    const firstValue = first[index] as number;
    const secondValue = second[index] as number;
    dotProduct += firstValue * secondValue;
    firstMagnitude += firstValue * firstValue;
    secondMagnitude += secondValue * secondValue;
  }
  const magnitude = Math.sqrt(firstMagnitude) * Math.sqrt(secondMagnitude);
  return magnitude === 0 ? 0 : dotProduct / magnitude;
}
