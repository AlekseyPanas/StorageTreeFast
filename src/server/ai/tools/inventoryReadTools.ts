import { z } from "zod";
import type { Item, ItemId } from "../../../shared/domain/item.ts";
import { presentItem } from "../../presentation/itemPresenter.ts";
import { defineTool, type ToolContext } from "../agentTool.ts";

const SEARCH_RESULT_LIMIT = 40;
const CHILD_LIST_LIMIT = 150;

/** Compact item summary used in tool results; keeps token use low. */
function summarizeItem(item: Item, context: ToolContext) {
  const view = presentItem(context.inventory.current(), item);
  return {
    id: item.id,
    name: item.name,
    kind: item.kind,
    volume: item.volume ? `${item.volume}  (${view.volumeLabel})` : "",
    matter: item.matter ? `${item.matter}  (${view.matterLabel})` : undefined,
    contents: item.contents || undefined,
    tags: item.tags.length ? item.tags : undefined,
    sections: item.sections.length ? item.sections : undefined,
  };
}

export const searchItemsTool = defineTool({
  name: "search_items",
  activityLabel: "Searching the inventory",
  description:
    "Hybrid keyword + semantic search over item names, contents and tags. Supports the search bar " +
    "qualifiers: in:<ancestor name or #id>, in?:<...> (also maybe-here), tag:<tag>, section:<section>, " +
    "kind:place|item|category, <field>=<value>, has:photo|contents|notes|issues|uncertain|spread|section, " +
    '"|" for any-of, "-" to negate. ' +
    "Use kind:category to find EEL category items. Returns best matches first.",
  schema: z.object({
    query: z.string().describe('e.g. "red box", "in:closet blanket", "kind:category cables"'),
    limit: z.number().int().min(1).max(SEARCH_RESULT_LIMIT).optional(),
  }),
  async execute(input, context) {
    const outcome = await context.inventory.search(input.query);
    const inventory = context.inventory.current();
    const results = outcome.hits.slice(0, input.limit ?? 15).flatMap((hit) => {
      const item = inventory.getItem(hit.itemId);
      return item ? [{ ...summarizeItem(item, context), matchedBy: hit.matchedBy }] : [];
    });
    return {
      totalMatches: outcome.hits.length,
      semanticSearch: outcome.semanticAvailable,
      results,
    };
  },
});

export const getItemTool = defineTool({
  name: "get_item",
  activityLabel: "Looking at an item",
  description:
    "Full details of one item: placement, notes, custom field values, photos, and every item " +
    "directly inside it (volume children) or part of it (matter children).",
  schema: z.object({ item_id: z.number().int() }),
  async execute(input, context) {
    const inventory = context.inventory.current();
    const item = inventory.getItem(input.item_id);
    if (!item) return { error: `No item with id ${input.item_id}` };

    const children = inventory
      .childLinksOf(item.id)
      .slice(0, CHILD_LIST_LIMIT)
      .map((link) => ({
        id: link.childId,
        name: inventory.getItem(link.childId)?.name,
        relation: link.relation,
        uncertain: link.uncertain || undefined,
        spread: link.spread || undefined,
      }));
    const issues = context.inventory.currentIssues().filter((issue) => issue.itemId === item.id);

    return {
      ...summarizeItem(item, context),
      notes: item.notes || undefined,
      fields: item.fields,
      // App photos can be looked at with view_photo; legacy Drive links cannot.
      photoIds: item.photos.filter((photoId) => !photoId.startsWith("http")),
      children,
      issues: issues.length
        ? issues.map((issue) => `${issue.severity}: ${issue.message}`)
        : undefined,
    };
  },
});

export const listInsideTool = defineTool({
  name: "list_inside",
  activityLabel: "Listing contents",
  description:
    "Lists everything inside an item, recursively up to `depth` levels, as an indented outline.",
  schema: z.object({ item_id: z.number().int(), depth: z.number().int().min(1).max(4).optional() }),
  async execute(input, context) {
    const inventory = context.inventory.current();
    if (!inventory.hasItem(input.item_id)) return { error: `No item with id ${input.item_id}` };

    const lines: string[] = [];
    const visited = new Set<ItemId>();
    const walk = (itemId: ItemId, level: number) => {
      if (level > (input.depth ?? 2) || lines.length >= CHILD_LIST_LIMIT) return;
      for (const link of inventory.childLinksOf(itemId)) {
        if (visited.has(link.childId)) continue;
        visited.add(link.childId);
        const child = inventory.getItem(link.childId);
        const marker = (link.uncertain ? "?" : "") + (link.relation === "matter" ? " (part)" : "");
        lines.push(`${"  ".repeat(level - 1)}- #${link.childId} ${child?.name ?? "?"}${marker}`);
        walk(link.childId, level + 1);
      }
    };
    walk(input.item_id, 1);
    return { outline: lines.join("\n") || "(nothing inside)" };
  },
});
