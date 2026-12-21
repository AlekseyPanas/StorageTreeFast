import type { ItemView } from "../../shared/api/contracts.ts";
import type { SectionDefinition } from "../../shared/domain/item.ts";
import type { NewItem } from "../../shared/domain/operations.ts";

/**
 * Grouping levels, applied in the user's order: each level splits the groups of the
 * level before it. Sorting then orders the items inside the innermost groups.
 */
export type GroupingLevel = "section" | "type" | "tag";

export const GROUPING_LEVELS: readonly GroupingLevel[] = ["section", "type", "tag"];

export const GROUPING_LABELS: Record<GroupingLevel, string> = {
  section: "Section",
  type: "Type",
  tag: "Tag",
};

export interface GroupingContext {
  sections: SectionDefinition[];
}

/** One group at one level: its label, and what a new item added to it starts with. */
interface GroupKey {
  id: string;
  label: string;
  draft: Partial<NewItem>;
}

/** The groups an item belongs to at a level, plus the order the groups appear in. */
interface LevelDefinition {
  keysOf: (item: ItemView) => GroupKey[];
  order: (context: GroupingContext) => (first: GroupKey, second: GroupKey) => number;
}

const NO_GROUP = "";

const LEVELS: Record<GroupingLevel, LevelDefinition> = {
  // An item in several sections is listed under each of them.
  section: {
    keysOf: (item) =>
      item.sections.length > 0
        ? item.sections.map((name) => ({ id: name, label: name, draft: { sections: [name] } }))
        : [{ id: NO_GROUP, label: "No section", draft: {} }],
    order: (context) => {
      const position = new Map(context.sections.map((section, index) => [section.name, index]));
      return (first, second) => rank(position, first.id) - rank(position, second.id);
    },
  },
  // Categories (EEL entries) first, then everything else.
  type: {
    keysOf: (item) =>
      item.kind === "category"
        ? [{ id: "category", label: "Categories", draft: { kind: "category" } }]
        : [{ id: "other", label: "Items and places", draft: {} }],
    order: () => (first, second) =>
      first.id === "category" ? -1 : second.id === "category" ? 1 : 0,
  },
  // By full tag, so "Body: Teeth" and "Body: Trimming" are separate groups; alphabetical
  // order keeps them next to "Body". Untagged items come last.
  tag: {
    keysOf: (item) => {
      const tags = [...new Set(item.tags)];
      return tags.length > 0
        ? tags.map((tag) => ({ id: tag, label: tag, draft: { tags: [tag] } }))
        : [{ id: NO_GROUP, label: "No tag", draft: {} }];
    },
    order: () => (first, second) =>
      first.id === NO_GROUP
        ? 1
        : second.id === NO_GROUP
          ? -1
          : first.label.localeCompare(second.label, undefined, { sensitivity: "base" }),
  },
};

/** Position in a known list; unknown (and "none") sort after every known entry. */
function rank(position: Map<string, number>, id: string): number {
  return position.get(id) ?? Number.MAX_SAFE_INTEGER;
}

export type ListEntry =
  | {
      type: "divider";
      /** Unique path of group ids, e.g. "section:Tech/type:category". */
      path: string;
      label: string;
      depth: number;
      count: number;
      collapsed: boolean;
      /** What an item added from this divider starts with (its section, tag or kind). */
      draft: Partial<NewItem>;
    }
  | { type: "item"; item: ItemView; path: string };

/**
 * Splits already sorted rows into nested groups and flattens them into list rows:
 * a divider per group followed by its contents. Groups keep the rows' order inside
 * them, collapsed groups show only their divider, and empty groups are left out.
 * A collapsed group still opens when it holds a `revealed` item (a Find match).
 */
export function arrangeEntries(
  rows: ItemView[],
  levels: GroupingLevel[],
  context: GroupingContext,
  collapsed: ReadonlySet<string>,
  revealed: (item: ItemView) => boolean = () => false,
): ListEntry[] {
  const isCollapsed = (path: string, groupRows: ItemView[]) =>
    collapsed.has(path) && !groupRows.some(revealed);
  return arrangeLevel(rows, levels, context, isCollapsed, { path: "", depth: 0, draft: {} });
}

interface Parent {
  path: string;
  depth: number;
  draft: Partial<NewItem>;
}

function arrangeLevel(
  rows: ItemView[],
  levels: GroupingLevel[],
  context: GroupingContext,
  isCollapsed: (path: string, groupRows: ItemView[]) => boolean,
  parent: Parent,
): ListEntry[] {
  const [level, ...remainingLevels] = levels;
  if (!level) return rows.map((item) => ({ type: "item", item, path: parent.path }));

  const groups = new Map<string, { key: GroupKey; rows: ItemView[] }>();
  for (const item of rows) {
    for (const key of LEVELS[level].keysOf(item)) {
      const group = groups.get(key.id) ?? { key, rows: [] };
      group.rows.push(item);
      groups.set(key.id, group);
    }
  }
  const compare = LEVELS[level].order(context);
  const ordered = [...groups.values()].sort((first, second) => compare(first.key, second.key));

  return ordered.flatMap(({ key, rows: groupRows }) => {
    const path = `${parent.path}/${level}:${key.id}`;
    const draft = mergeDrafts(parent.draft, key.draft);
    const collapsedHere = isCollapsed(path, groupRows);
    const divider: ListEntry = {
      type: "divider",
      path,
      label: key.label,
      depth: parent.depth,
      count: groupRows.length,
      collapsed: collapsedHere,
      draft,
    };
    if (collapsedHere) return [divider];
    return [
      divider,
      ...arrangeLevel(groupRows, remainingLevels, context, isCollapsed, {
        path,
        depth: parent.depth + 1,
        draft,
      }),
    ];
  });
}

function mergeDrafts(first: Partial<NewItem>, second: Partial<NewItem>): Partial<NewItem> {
  return {
    ...first,
    ...second,
    sections: [...(first.sections ?? []), ...(second.sections ?? [])],
    tags: [...(first.tags ?? []), ...(second.tags ?? [])],
  };
}

/**
 * The group an item row sits in at a level, read from its path; e.g. the tag of
 * "/section:Tech/tag:Body: Teeth" is "Body: Teeth". Lets rows skip repeating it.
 */
export function groupAt(path: string, level: GroupingLevel): string | null {
  const prefix = `${level}:`;
  const segment = path.split("/").find((part) => part.startsWith(prefix));
  return segment === undefined ? null : segment.slice(prefix.length);
}
