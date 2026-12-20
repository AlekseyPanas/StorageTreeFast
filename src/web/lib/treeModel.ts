/**
 * Builds the tree shown in the Tree view from item parent links.
 *
 * Items can have several parents, so the "tree" is really a graph rendered as
 * a tree (an item appears under each parent). When a search hides some items,
 * a visible item is attached to its nearest visible ancestor and the hidden
 * items in between are reported as `via`, e.g. A -> (B hidden) -> C shows as
 * C > A "via B".
 */

import type { ItemView, ParentLinkView } from "../../shared/api/contracts.ts";

export interface TreeEdge {
  childId: number;
  /** Hidden ancestors between the parent and the child, nearest-to-parent first. */
  via: number[];
  uncertain: boolean;
  /** True if any hop along the edge is a matter (part-of) relation. */
  matter: boolean;
  spread: boolean;
}

export interface TreeModel {
  rootIds: number[];
  childrenOf: Map<number, TreeEdge[]>;
}

interface AncestorPath {
  ancestorId: number;
  via: number[];
  uncertain: boolean;
  matter: boolean;
  spread: boolean;
}

const KIND_ORDER = { place: 0, item: 1, category: 2 } as const;

export function buildTreeModel(items: ItemView[], visibleIds: Set<number> | null): TreeModel {
  const itemsById = new Map(items.map((item) => [item.id, item]));
  const isVisible = (itemId: number) =>
    itemsById.has(itemId) && (visibleIds === null || visibleIds.has(itemId));
  const nearestVisible = createNearestVisibleFinder(itemsById, isVisible);

  const childrenOf = new Map<number, TreeEdge[]>();
  const rootIds: number[] = [];

  for (const item of items) {
    if (!isVisible(item.id)) continue;
    // A loop in bad data can lead an item back to itself; that is not a parent.
    const ancestors = nearestVisible(item.id).filter((ancestor) => ancestor.ancestorId !== item.id);
    if (ancestors.length === 0) rootIds.push(item.id);

    for (const ancestor of ancestors) {
      const edges = childrenOf.get(ancestor.ancestorId) ?? [];
      edges.push({
        childId: item.id,
        via: ancestor.via,
        uncertain: ancestor.uncertain,
        matter: ancestor.matter,
        spread: ancestor.spread,
      });
      childrenOf.set(ancestor.ancestorId, edges);
    }
  }

  const byDisplayOrder = (firstId: number, secondId: number) =>
    compareItems(itemsById.get(firstId), itemsById.get(secondId));
  for (const edges of childrenOf.values())
    edges.sort((first, second) => byDisplayOrder(first.childId, second.childId));
  rootIds.sort(byDisplayOrder);
  return { rootIds, childrenOf };
}

/**
 * Returns, for an item, its nearest visible ancestor along every parent path.
 * Results are memoized per item; cycles in bad data are cut off.
 */
function createNearestVisibleFinder(
  itemsById: Map<number, ItemView>,
  isVisible: (itemId: number) => boolean,
) {
  const memo = new Map<number, AncestorPath[]>();
  const inProgress = new Set<number>();

  const find = (itemId: number): AncestorPath[] => {
    const cached = memo.get(itemId);
    if (cached) return cached;
    if (inProgress.has(itemId)) return [];
    inProgress.add(itemId);

    const paths = new Map<number, AncestorPath>();
    for (const link of itemsById.get(itemId)?.parents ?? []) {
      for (const path of pathsThroughLink(link, isVisible, find)) {
        const existing = paths.get(path.ancestorId);
        // Keep the most direct route to each ancestor.
        if (!existing || path.via.length < existing.via.length) paths.set(path.ancestorId, path);
      }
    }

    inProgress.delete(itemId);
    const result = [...paths.values()];
    memo.set(itemId, result);
    return result;
  };
  return find;
}

function pathsThroughLink(
  link: ParentLinkView,
  isVisible: (itemId: number) => boolean,
  find: (itemId: number) => AncestorPath[],
): AncestorPath[] {
  const hop = {
    uncertain: link.uncertain,
    matter: link.relation === "matter",
    spread: link.spread,
  };
  if (isVisible(link.parentId)) return [{ ancestorId: link.parentId, via: [], ...hop }];

  return find(link.parentId).map((upper) => ({
    ancestorId: upper.ancestorId,
    via: [...upper.via, link.parentId],
    uncertain: upper.uncertain || hop.uncertain,
    matter: upper.matter || hop.matter,
    spread: upper.spread || hop.spread,
  }));
}

function compareItems(first: ItemView | undefined, second: ItemView | undefined): number {
  if (!first || !second) return 0;
  const kindDifference = KIND_ORDER[first.kind] - KIND_ORDER[second.kind];
  return kindDifference !== 0 ? kindDifference : first.name.localeCompare(second.name);
}

/** Counts every item reachable below a node (used for "12 inside" badges). */
export function countDescendants(
  model: TreeModel,
  itemId: number,
  seen = new Set<number>(),
): number {
  let count = 0;
  for (const edge of model.childrenOf.get(itemId) ?? []) {
    if (seen.has(edge.childId)) continue;
    seen.add(edge.childId);
    count += 1 + countDescendants(model, edge.childId, seen);
  }
  return count;
}
