import type { Item, ItemId } from "../../shared/domain/item.ts";
import type { LexicalHit } from "./lexicalIndex.ts";
import type { SemanticHit } from "./semanticIndex.ts";

export type MatchSource = "keyword" | "meaning";

export interface RankedHit {
  itemId: ItemId;
  score: number;
  matchedBy: MatchSource[];
}

export interface HybridSearchTuning {
  /** Reciprocal rank fusion constant; larger flattens the influence of rank. */
  rankConstant: number;
  /** Most semantic hits allowed into the result set. */
  maxSemanticHits: number;
  /** Absolute similarity a semantic hit needs, regardless of rank. */
  minimumSimilarity: number;
  /** Semantic hits must be within this distance of the best similarity. */
  similarityWindow: number;
  /** Extra weight on keyword ranks, since exact words are the strongest signal. */
  keywordWeight: number;
}

export const DEFAULT_TUNING: HybridSearchTuning = {
  rankConstant: 60,
  maxSemanticHits: 25,
  minimumSimilarity: 0.42,
  similarityWindow: 0.14,
  keywordWeight: 1.5,
};

/**
 * Fuses keyword and semantic rankings with reciprocal rank fusion (the approach
 * used by MongoDB Atlas $rankFusion): each list contributes weight / (k + rank),
 * so an item ranked well by both lists rises to the top.
 *
 * Keyword hits are always kept. Semantic hits are kept only if they are both
 * close enough to the best semantic match and above an absolute floor, which
 * stops "meaning" search from returning the whole inventory.
 */
export function fuseRankings(
  lexicalHits: LexicalHit[],
  semanticHits: SemanticHit[],
  tuning: HybridSearchTuning = DEFAULT_TUNING,
): RankedHit[] {
  const fused = new Map<ItemId, RankedHit>();
  const contribute = (itemId: ItemId, rank: number, weight: number, source: MatchSource) => {
    const hit = fused.get(itemId) ?? { itemId, score: 0, matchedBy: [] };
    hit.score += weight / (tuning.rankConstant + rank + 1);
    hit.matchedBy.push(source);
    fused.set(itemId, hit);
  };

  lexicalHits.forEach((hit, rank) => contribute(hit.itemId, rank, tuning.keywordWeight, "keyword"));
  selectSemanticHits(semanticHits, tuning).forEach((hit, rank) =>
    contribute(hit.itemId, rank, 1, "meaning"),
  );

  return [...fused.values()].sort((first, second) => second.score - first.score);
}

export function selectSemanticHits(
  semanticHits: SemanticHit[],
  tuning: HybridSearchTuning,
): SemanticHit[] {
  const best = semanticHits[0]?.similarity ?? 0;
  const threshold = Math.max(tuning.minimumSimilarity, best - tuning.similarityWindow);
  return semanticHits.filter((hit) => hit.similarity >= threshold).slice(0, tuning.maxSemanticHits);
}

/** Default ordering when no free text is given: by name. */
export function alphabeticalHits(items: Item[]): RankedHit[] {
  return [...items]
    .sort((first, second) => first.name.localeCompare(second.name))
    .map((item) => ({ itemId: item.id, score: 0, matchedBy: [] }));
}
