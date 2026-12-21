import type { Item, ItemId } from "../../shared/domain/item.ts";
import { editDistance, tokenize } from "./textTokens.ts";

/** How strongly each item field counts toward a keyword match. */
const FIELD_WEIGHTS = { name: 3, tags: 1.5, sections: 1, contents: 1, notes: 0.6 } as const;

/** Partial credit for non exact token matches. */
const PREFIX_MATCH_FACTOR = 0.7;
const FUZZY_MATCH_FACTOR = 0.45;
const EXACT_NAME_BONUS = 20;
const NAME_PHRASE_BONUS = 6;

// Standard BM25 constants.
const TERM_SATURATION = 1.2;
const LENGTH_NORMALIZATION = 0.75;

interface IndexedDocument {
  itemId: ItemId;
  normalizedName: string;
  /** Weighted term frequencies across all fields. */
  termWeights: Map<string, number>;
  length: number;
}

export interface LexicalHit {
  itemId: ItemId;
  score: number;
}

/**
 * Keyword index over item text using BM25 scoring, with prefix matching (for
 * search-as-you-type) and single-typo tolerance on longer words.
 */
export class LexicalIndex {
  private documents = new Map<ItemId, IndexedDocument>();
  private documentFrequency = new Map<string, number>();
  private averageLength = 1;

  rebuild(items: Item[]): void {
    this.documents = new Map(items.map((item) => [item.id, indexDocument(item)]));
    this.documentFrequency = new Map();

    let totalLength = 0;
    for (const document of this.documents.values()) {
      totalLength += document.length;
      for (const term of document.termWeights.keys()) {
        this.documentFrequency.set(term, (this.documentFrequency.get(term) ?? 0) + 1);
      }
    }
    this.averageLength = Math.max(1, totalLength / Math.max(1, this.documents.size));
  }

  search(query: string): LexicalHit[] {
    const queryTerms = tokenize(query);
    if (queryTerms.length === 0) return [];
    // A word that matches somewhere exactly (or as a prefix) is not a typo, so it never fuzzy matches.
    const fuzzyTerms = new Set(queryTerms.filter((term) => this.mayBeTypo(term)));

    const normalizedQuery = query.trim().toLowerCase();
    const hits: LexicalHit[] = [];

    for (const document of this.documents.values()) {
      const score = this.scoreDocument(document, queryTerms, normalizedQuery, fuzzyTerms);
      if (score > 0) hits.push({ itemId: document.itemId, score });
    }
    return hits.sort((first, second) => second.score - first.score);
  }

  /** Every query term must match something, otherwise the item is not a keyword hit. */
  private scoreDocument(
    document: IndexedDocument,
    queryTerms: string[],
    normalizedQuery: string,
    fuzzyTerms: Set<string>,
  ): number {
    let total = 0;
    for (const queryTerm of queryTerms) {
      const termScore = this.bestTermScore(document, queryTerm, fuzzyTerms.has(queryTerm));
      if (termScore === 0) return 0;
      total += termScore;
    }

    if (document.normalizedName === normalizedQuery) total += EXACT_NAME_BONUS;
    else if (document.normalizedName.includes(normalizedQuery)) total += NAME_PHRASE_BONUS;
    return total;
  }

  private bestTermScore(document: IndexedDocument, queryTerm: string, allowFuzzy: boolean): number {
    let best = 0;
    for (const [documentTerm, weight] of document.termWeights) {
      const matchFactor =
        termMatchFactor(queryTerm, documentTerm) ||
        (allowFuzzy && editDistance(queryTerm, documentTerm, 1) <= 1 ? FUZZY_MATCH_FACTOR : 0);
      if (matchFactor === 0) continue;
      best = Math.max(best, matchFactor * this.bm25(documentTerm, weight, document.length));
    }
    return best;
  }

  private mayBeTypo(queryTerm: string): boolean {
    if (queryTerm.length < MINIMUM_FUZZY_LENGTH) return false;
    for (const indexedTerm of this.documentFrequency.keys()) {
      if (termMatchFactor(queryTerm, indexedTerm) > 0) return false;
    }
    return true;
  }

  private bm25(term: string, termWeight: number, documentLength: number): number {
    const documentCount = this.documents.size;
    const frequency = this.documentFrequency.get(term) ?? 0;
    const inverseFrequency = Math.log(1 + (documentCount - frequency + 0.5) / (frequency + 0.5));
    const lengthRatio = documentLength / this.averageLength;
    const saturation =
      (termWeight * (TERM_SATURATION + 1)) /
      (termWeight +
        TERM_SATURATION * (1 - LENGTH_NORMALIZATION + LENGTH_NORMALIZATION * lengthRatio));
    return inverseFrequency * saturation;
  }
}

/** Typos are only forgiven on longer words; short words have too many one-letter neighbours. */
const MINIMUM_FUZZY_LENGTH = 5;

function termMatchFactor(queryTerm: string, documentTerm: string): number {
  if (queryTerm === documentTerm) return 1;
  if (queryTerm.length >= 2 && documentTerm.startsWith(queryTerm)) return PREFIX_MATCH_FACTOR;
  return 0;
}

function indexDocument(item: Item): IndexedDocument {
  const termWeights = new Map<string, number>();
  const addField = (text: string, weight: number) => {
    for (const term of tokenize(text)) termWeights.set(term, (termWeights.get(term) ?? 0) + weight);
  };

  addField(item.name, FIELD_WEIGHTS.name);
  addField(item.tags.join(" "), FIELD_WEIGHTS.tags);
  addField(item.sections.join(" "), FIELD_WEIGHTS.sections);
  addField(item.contents, FIELD_WEIGHTS.contents);
  addField(item.notes, FIELD_WEIGHTS.notes);

  const length = [...termWeights.values()].reduce((sum, weight) => sum + weight, 0);
  return { itemId: item.id, normalizedName: item.name.trim().toLowerCase(), termWeights, length };
}
