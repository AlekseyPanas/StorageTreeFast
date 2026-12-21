import { useEffect, useMemo, useState } from "preact/hooks";
import type { ItemView } from "../../shared/api/contracts.ts";
import { ROOT_ITEM_ID } from "../../shared/domain/item.ts";
import { useApp } from "../state/appContext.tsx";
import { FindHighlight } from "../components/FindHighlight.tsx";
import { idsLeadingToMatches, matchesFind } from "../lib/find.ts";
import { KIND_ICONS } from "../lib/itemDisplay.ts";
import {
  buildTreeModel,
  countDescendants,
  type TreeEdge,
  type TreeModel,
} from "../lib/treeModel.ts";

type RelationFilter = "all" | "volume" | "matter";

/** Unfiltered trees open two levels deep; filtered trees open fully so every match is visible. */
const DEFAULT_OPEN_DEPTH = 2;

export function TreeView() {
  const { store, visibleIds, findNeedle } = useApp();
  const items = store.snapshot?.items ?? [];
  const [relationFilter, setRelationFilter] = useState<RelationFilter>("all");
  // Expansion overrides keyed by tree path, so the same item can be open in one place and closed in another.
  const [overrides, setOverrides] = useState<Map<string, boolean>>(new Map());

  const model = useMemo(
    () => buildTreeModel(filterRelations(items, relationFilter), visibleIds),
    [items, visibleIds, relationFilter],
  );
  const itemsById = store.itemsById;
  const isFiltered = visibleIds !== null;
  // Find also opens the branches that lead to a match (hiding nothing); new find text starts fresh.
  const leadingToMatches = useMemo(
    () => idsLeadingToMatches(model, itemsById, findNeedle),
    [model, itemsById, findNeedle],
  );
  useEffect(() => setOverrides(new Map()), [findNeedle]);

  const toggle = (pathKey: string, open: boolean) =>
    setOverrides(new Map(overrides).set(pathKey, !open));
  const setAll = (open: boolean) => {
    const next = new Map<string, boolean>();
    walkPaths(model, (pathKey) => next.set(pathKey, open));
    setOverrides(next);
  };

  return (
    <div class="tree-view">
      <div class="view-toolbar">
        <div class="segmented">
          {(["all", "volume", "matter"] as RelationFilter[]).map((option) => (
            <button
              key={option}
              class={relationFilter === option ? "active" : ""}
              onClick={() => setRelationFilter(option)}
            >
              {
                {
                  all: "Everything",
                  volume: "Where things are",
                  matter: "What things are made of",
                }[option]
              }
            </button>
          ))}
        </div>
        <div class="toolbar-actions">
          <button onClick={() => setAll(true)}>Expand all</button>
          <button onClick={() => setAll(false)}>Collapse all</button>
        </div>
      </div>
      <p class="legend muted">
        <span class="edge-tag uncertain">?</span> maybe here ·{" "}
        <span class="edge-tag spread">spread</span> partly here ·{" "}
        <span class="edge-tag matter">part</span> part of · <span class="via">via …</span> hidden by
        the search
      </p>

      {model.rootIds.length === 0 && <p class="empty">Nothing matches the search.</p>}
      <ul class="tree">
        {model.rootIds.map((rootId) => (
          <TreeNode
            key={rootId}
            item={itemsById.get(rootId)}
            edge={null}
            model={model}
            itemsById={itemsById}
            pathKey={String(rootId)}
            depth={0}
            ancestors={new Set()}
            isOpen={(pathKey, depth, itemId) =>
              overrides.get(pathKey) ??
              (leadingToMatches.has(itemId) || isFiltered || depth < DEFAULT_OPEN_DEPTH)
            }
            onToggle={toggle}
          />
        ))}
      </ul>
    </div>
  );
}

interface TreeNodeProps {
  item: ItemView | undefined;
  edge: TreeEdge | null;
  model: TreeModel;
  itemsById: Map<number, ItemView>;
  pathKey: string;
  depth: number;
  /** Items above this node on the current branch, to stop on cycles. */
  ancestors: Set<number>;
  isOpen: (pathKey: string, depth: number, itemId: number) => boolean;
  onToggle: (pathKey: string, currentlyOpen: boolean) => void;
}

function TreeNode(props: TreeNodeProps) {
  const { openItem, startNewItem, findNeedle } = useApp();
  const { item, edge, model, itemsById, pathKey, depth } = props;
  if (!item) return null;

  const children = props.ancestors.has(item.id) ? [] : (model.childrenOf.get(item.id) ?? []);
  const open = props.isOpen(pathKey, depth, item.id);
  const descendantCount = children.length > 0 ? countDescendants(model, item.id) : 0;
  const branchAncestors = new Set(props.ancestors).add(item.id);

  return (
    <li class={`tree-node kind-${item.kind}`}>
      <div
        class="tree-row"
        style={{ "--depth": depth }}
        data-find-match={matchesFind(item, findNeedle) || undefined}
      >
        {children.length > 0 ? (
          <button
            class="twisty"
            onClick={() => props.onToggle(pathKey, open)}
            aria-label={open ? "Collapse" : "Expand"}
          >
            {open ? "▾" : "▸"}
          </button>
        ) : (
          <span class="twisty-spacer" />
        )}
        <button class="tree-label" onClick={() => openItem(item.id)} title={item.name}>
          <span class="kind-icon">{KIND_ICONS[item.kind]}</span>
          <FindHighlight text={item.name} />
        </button>
        {edge && <EdgeTags edge={edge} itemsById={itemsById} />}
        {!edge && depth === 0 && item.volumeLabel && <span class="via">in {item.volumeLabel}</span>}
        {descendantCount > 0 && !open && <span class="count">{descendantCount}</span>}
        {item.kind !== "category" && (
          <button
            class="add-inside"
            title={`Add an item inside ${item.name}`}
            onClick={() => startNewItem({ volume: String(item.id) })}
          >
            +
          </button>
        )}
      </div>
      {open && children.length > 0 && (
        <ul>
          {children.map((childEdge) => (
            <TreeNode
              {...props}
              key={childEdge.childId}
              item={itemsById.get(childEdge.childId)}
              edge={childEdge}
              pathKey={`${pathKey}/${childEdge.childId}`}
              depth={depth + 1}
              ancestors={branchAncestors}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

function EdgeTags({ edge, itemsById }: { edge: TreeEdge; itemsById: Map<number, ItemView> }) {
  const viaNames = edge.via
    .filter((itemId) => itemId !== ROOT_ITEM_ID)
    .map((itemId) => itemsById.get(itemId)?.name ?? `#${itemId}`);
  return (
    <>
      {edge.uncertain && (
        <span class="edge-tag uncertain" title="Possibly here">
          ?
        </span>
      )}
      {edge.spread && (
        <span class="edge-tag spread" title="Spread across several places">
          spread
        </span>
      )}
      {edge.matter && (
        <span class="edge-tag matter" title="Physical part of the item above">
          part
        </span>
      )}
      {viaNames.length > 0 && <span class="via">via {viaNames.join(" › ")}</span>}
    </>
  );
}

/** Keeps only one kind of link. The matter view also drops items that take no part in any matter link. */
function filterRelations(items: ItemView[], filter: RelationFilter): ItemView[] {
  if (filter === "all") return items;
  const filtered = items.map((item) => ({
    ...item,
    parents: item.parents.filter((link) => link.relation === filter),
  }));
  if (filter === "volume") return filtered;

  const involved = new Set<number>();
  for (const item of filtered) {
    for (const link of item.parents) {
      involved.add(item.id);
      involved.add(link.parentId);
    }
  }
  return filtered.filter((item) => involved.has(item.id));
}

function walkPaths(model: TreeModel, visit: (pathKey: string) => void): void {
  const walk = (itemId: number, pathKey: string, seen: Set<number>) => {
    visit(pathKey);
    if (seen.has(itemId)) return;
    const nextSeen = new Set(seen).add(itemId);
    for (const edge of model.childrenOf.get(itemId) ?? [])
      walk(edge.childId, `${pathKey}/${edge.childId}`, nextSeen);
  };
  for (const rootId of model.rootIds) walk(rootId, String(rootId), new Set());
}
