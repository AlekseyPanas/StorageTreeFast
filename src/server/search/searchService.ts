import type { Item, ItemId } from "../../shared/domain/item.ts";
import type { Inventory } from "../domain/inventory.ts";
import {
  alphabeticalHits,
  fuseRankings,
  type HybridSearchTuning,
  DEFAULT_TUNING,
  type RankedHit,
} from "./hybridSearch.ts";
import { LexicalIndex } from "./lexicalIndex.ts";
import { collectAncestorIds, matchesAllFilters, type FilterContext } from "./searchFilters.ts";
import { parseSearchQuery } from "./searchQuery.ts";
import type { SemanticIndex } from "./semanticIndex.ts";

export interface SearchOutcome {
  hits: RankedHit[];
  /** False when the embedding model is unreachable and only keyword search ran. */
  semanticAvailable: boolean;
}

/**
 * Runs search bar queries: applies qualifiers, then ranks the remaining items
 * with hybrid keyword + semantic search. Call `reindex` after inventory changes.
 */
export class SearchService {
  private readonly lexicalIndex = new LexicalIndex();
  private readonly semanticIndex: SemanticIndex;
  private readonly tuning: HybridSearchTuning;

  constructor(semanticIndex: SemanticIndex, tuning: HybridSearchTuning = DEFAULT_TUNING) {
    this.semanticIndex = semanticIndex;
    this.tuning = tuning;
  }

  /** Rebuilds the keyword index now and refreshes embeddings in the background. */
  reindex(items: Item[]): Promise<void> {
    this.lexicalIndex.rebuild(items);
    return this.semanticIndex.sync(items).catch((error: unknown) => {
      console.warn(`Semantic index refresh failed, keyword search still works: ${String(error)}`);
    });
  }

  async search(
    inventory: Inventory,
    queryText: string,
    itemIdsWithIssues: Set<ItemId>,
  ): Promise<SearchOutcome> {
    const query = parseSearchQuery(queryText);
    const candidates = this.applyFilters(inventory, query.filters, itemIdsWithIssues);
    const semanticAvailable = this.semanticIndex.isReady();

    if (!query.freeText) return { hits: alphabeticalHits(candidates), semanticAvailable };

    const candidateIds = new Set(candidates.map((item) => item.id));
    const lexicalHits = this.lexicalIndex
      .search(query.freeText)
      .filter((hit) => candidateIds.has(hit.itemId));
    const semanticHits = (await this.semanticSearch(query.freeText)).filter((hit) =>
      candidateIds.has(hit.itemId),
    );

    return { hits: fuseRankings(lexicalHits, semanticHits, this.tuning), semanticAvailable };
  }

  private applyFilters(
    inventory: Inventory,
    filters: ReturnType<typeof parseSearchQuery>["filters"],
    itemIdsWithIssues: Set<ItemId>,
  ): Item[] {
    const items = inventory.allItems();
    if (filters.length === 0) return items;

    // Ancestor sets are memoized per query since several filters may need them.
    const ancestorCache = new Map<string, Set<ItemId>>();
    const context: FilterContext = {
      inventory,
      itemIdsWithIssues,
      ancestorIdsOf: (itemId, includePossible) => {
        const cacheKey = `${itemId}|${includePossible}`;
        let ancestors = ancestorCache.get(cacheKey);
        if (!ancestors) {
          ancestors = collectAncestorIds(inventory, itemId, includePossible);
          ancestorCache.set(cacheKey, ancestors);
        }
        return ancestors;
      },
    };
    return items.filter((item) => matchesAllFilters(item, filters, context));
  }

  private async semanticSearch(text: string) {
    try {
      return await this.semanticIndex.search(text);
    } catch (error) {
      console.warn(`Semantic search failed, using keywords only: ${String(error)}`);
      return [];
    }
  }
}
