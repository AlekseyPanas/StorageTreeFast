import type { FieldDefinition, Item, ItemId, TagDefinition } from "../../shared/domain/item.ts";
import { ROOT_ITEM_ID } from "../../shared/domain/item.ts";
import {
  type PlacementExpression,
  type PlacementLink,
  type PlacementSyntaxError,
  placementLinks,
  tryParsePlacement,
} from "../../shared/domain/placementSyntax.ts";

export type ParentRelation = "volume" | "matter";

/** A directed edge from a child to one of its parents. */
export interface ParentLink extends PlacementLink {
  childId: ItemId;
  relation: ParentRelation;
}

export interface ParsedPlacement {
  expression: PlacementExpression;
  error: PlacementSyntaxError | null;
}

/**
 * The whole inventory held in memory: items, user defined fields and tags,
 * plus relationship lookups derived from the placement expressions.
 *
 * Derived data (parsed placements, child index) is computed lazily and
 * invalidated on every mutation, so callers never see stale relationships.
 */
export class Inventory {
  private readonly itemsById: Map<ItemId, Item>;
  private readonly fieldsByKey: Map<string, FieldDefinition>;
  private readonly tagsByName: Map<string, TagDefinition>;

  private parsedPlacementCache = new Map<string, ParsedPlacement>();
  private childLinksCache: Map<ItemId, ParentLink[]> | null = null;

  constructor(items: Item[], fields: FieldDefinition[], tags: TagDefinition[]) {
    this.itemsById = new Map(items.map((item) => [item.id, item]));
    this.fieldsByKey = new Map(fields.map((field) => [field.key, field]));
    this.tagsByName = new Map(tags.map((tag) => [tag.name, tag]));
  }

  /** Deep copy, used to try operations without touching the live state. */
  clone(): Inventory {
    return new Inventory(
      structuredClone(this.allItems()),
      structuredClone(this.allFields()),
      structuredClone(this.allTags()),
    );
  }

  // ---- items --------------------------------------------------------------

  getItem(itemId: ItemId): Item | undefined {
    return this.itemsById.get(itemId);
  }

  requireItem(itemId: ItemId): Item {
    const item = this.itemsById.get(itemId);
    if (!item) throw new Error(`Item ${itemId} does not exist`);
    return item;
  }

  hasItem(itemId: ItemId): boolean {
    return this.itemsById.has(itemId);
  }

  allItems(): Item[] {
    return [...this.itemsById.values()];
  }

  putItem(item: Item): void {
    this.itemsById.set(item.id, item);
    this.invalidateDerivedData();
  }

  removeItem(itemId: ItemId): void {
    this.itemsById.delete(itemId);
    this.invalidateDerivedData();
  }

  nextItemId(): ItemId {
    let highest = ROOT_ITEM_ID;
    for (const itemId of this.itemsById.keys()) highest = Math.max(highest, itemId);
    return highest + 1;
  }

  // ---- fields and tags ----------------------------------------------------

  allFields(): FieldDefinition[] {
    return [...this.fieldsByKey.values()];
  }

  getField(key: string): FieldDefinition | undefined {
    return this.fieldsByKey.get(key);
  }

  putField(field: FieldDefinition): void {
    this.fieldsByKey.set(field.key, field);
  }

  removeField(key: string): void {
    this.fieldsByKey.delete(key);
  }

  allTags(): TagDefinition[] {
    return [...this.tagsByName.values()];
  }

  hasTag(name: string): boolean {
    return this.tagsByName.has(name);
  }

  putTag(tag: TagDefinition): void {
    this.tagsByName.set(tag.name, tag);
  }

  // ---- relationships ------------------------------------------------------

  /** Parses (with caching) the volume or matter placement of an item. */
  placementOf(item: Item, relation: ParentRelation): ParsedPlacement {
    const source = relation === "volume" ? item.volume : item.matter;
    const cached = this.parsedPlacementCache.get(source);
    if (cached) return cached;

    const result = tryParsePlacement(source);
    const parsed: ParsedPlacement = { expression: result.expression ?? [], error: result.error };
    this.parsedPlacementCache.set(source, parsed);
    return parsed;
  }

  /** Every parent edge of an item, volume edges first. */
  parentLinksOf(itemId: ItemId): ParentLink[] {
    const item = this.itemsById.get(itemId);
    if (!item) return [];

    const relations: ParentRelation[] = ["volume", "matter"];
    return relations.flatMap((relation) =>
      placementLinks(this.placementOf(item, relation).expression).map((link) => ({
        ...link,
        childId: itemId,
        relation,
      })),
    );
  }

  childLinksOf(itemId: ItemId): ParentLink[] {
    return this.childLinkIndex().get(itemId) ?? [];
  }

  /**
   * The single most representative path from the root down to the item's parent,
   * preferring definite volume parents, then matter parents, then possibilities.
   * Returned root first, excluding the item itself.
   */
  primaryAncestorChain(itemId: ItemId): Item[] {
    const chain: Item[] = [];
    const visited = new Set<ItemId>([itemId]);
    let current = this.primaryParentLink(itemId);

    while (current && !visited.has(current.parentId)) {
      const parent = this.itemsById.get(current.parentId);
      if (!parent) break;
      chain.unshift(parent);
      visited.add(parent.id);
      current = this.primaryParentLink(parent.id);
    }
    return chain;
  }

  primaryParentLink(itemId: ItemId): ParentLink | undefined {
    const links = this.parentLinksOf(itemId).filter((link) => this.itemsById.has(link.parentId));
    const rank = (link: ParentLink) =>
      (link.uncertain ? 2 : 0) + (link.relation === "matter" ? 1 : 0);
    return [...links].sort((first, second) => rank(first) - rank(second))[0];
  }

  /** True if `ancestorId` is reachable from `itemId` through any parent edges. */
  isDescendantOf(itemId: ItemId, ancestorId: ItemId): boolean {
    const visited = new Set<ItemId>();
    const pending = [itemId];

    while (pending.length > 0) {
      const currentId = pending.pop() as ItemId;
      for (const link of this.parentLinksOf(currentId)) {
        if (link.parentId === ancestorId) return true;
        if (!visited.has(link.parentId)) {
          visited.add(link.parentId);
          pending.push(link.parentId);
        }
      }
    }
    return false;
  }

  private childLinkIndex(): Map<ItemId, ParentLink[]> {
    if (this.childLinksCache) return this.childLinksCache;

    const index = new Map<ItemId, ParentLink[]>();
    for (const itemId of this.itemsById.keys()) {
      for (const link of this.parentLinksOf(itemId)) {
        const siblings = index.get(link.parentId) ?? [];
        siblings.push(link);
        index.set(link.parentId, siblings);
      }
    }
    this.childLinksCache = index;
    return index;
  }

  private invalidateDerivedData(): void {
    this.childLinksCache = null;
  }
}
