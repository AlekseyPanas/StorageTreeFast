import { z } from "zod";
import type { ItemId } from "../../../shared/domain/item.ts";
import type { InventoryOperation, ItemChanges } from "../../../shared/domain/operations.ts";
import { defineTool, type ToolContext } from "../agentTool.ts";

/** "$1"-style references let one batch create an item and place other things inside it. */
const itemReference = z
  .union([z.number().int(), z.string().regex(/^\$\d+$/)])
  .describe('An existing item id, or "$N" referring to an item created earlier in this batch');

const fieldValue = z.union([z.string(), z.number(), z.boolean(), z.null()]);

const itemFieldsShape = {
  name: z.string().optional(),
  kind: z.enum(["place", "item", "category"]).optional(),
  tags: z.array(z.string()).optional().describe("The complete tag list after the change"),
  sections: z
    .array(z.string())
    .optional()
    .describe("The complete list of sections after the change; each must already exist"),
  volume: z
    .string()
    .optional()
    .describe('Placement syntax; may use "$N", e.g. "$1" or "376, 678?"'),
  matter: z
    .string()
    .optional()
    .describe("Placement syntax for matter parents (what this is a part of)"),
  contents: z.string().optional().describe("What is probably inside, as free text"),
  notes: z.string().optional(),
  fields: z.record(z.string(), fieldValue).optional().describe("Custom column values to set"),
};

const changeSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_item"),
    ref: z
      .string()
      .regex(/^\$\d+$/)
      .describe('Name for the new item within this batch, e.g. "$1"'),
    ...itemFieldsShape,
    name: z.string(),
    summary: z.string(),
    reason: z.string(),
  }),
  z.object({
    action: z.literal("update_item"),
    item_id: itemReference,
    ...itemFieldsShape,
    summary: z.string(),
    reason: z.string(),
  }),
  z.object({
    action: z.literal("delete_item"),
    item_id: itemReference,
    move_children_to: itemReference.optional().describe("Required when other items are inside it"),
    summary: z.string(),
    reason: z.string(),
  }),
  z.object({
    action: z.literal("attach_photo"),
    item_id: itemReference,
    photo_id: z.string().describe("A photo id from the user's message"),
    summary: z.string(),
    reason: z.string(),
  }),
  z.object({
    action: z.literal("create_tag"),
    tag: z.string(),
    description: z.string(),
    summary: z.string(),
    reason: z.string(),
  }),
  z.object({
    action: z.literal("create_section"),
    section: z.string(),
    description: z.string(),
    summary: z.string(),
    reason: z.string(),
  }),
]);

type ProposedChange = z.infer<typeof changeSchema>;

export const proposeChangesTool = defineTool({
  name: "propose_changes",
  activityLabel: "Preparing edits for your approval",
  description:
    "Proposes inventory edits. Nothing is applied: each change appears in the user's approval list. " +
    "The whole batch is validated against the inventory rules first; if anything is invalid the batch " +
    "is rejected with the reasons, so fix it and call again. Give each change a short summary and the reason " +
    "you believe the user wants it.",
  schema: z.object({ changes: z.array(changeSchema).min(1) }),
  async execute(input, context) {
    const placeholderIds = assignPlaceholderIds(input.changes, context);
    let operations: InventoryOperation[];
    try {
      operations = input.changes.map((change) => toOperation(change, placeholderIds));
    } catch (error) {
      return { accepted: false, error: (error as Error).message };
    }

    const drafts = operations.map((operation, index) => ({
      operation,
      summary: (input.changes[index] as ProposedChange).summary,
      reason: (input.changes[index] as ProposedChange).reason,
    }));
    const result = context.proposals.createBatch(context.conversationId, drafts);
    if (!result.ok) {
      return {
        accepted: false,
        error: result.message,
        problems: result.errors.map((issue) => issue.message),
      };
    }

    return {
      accepted: true,
      note: "Shown to the user for approval; they may accept, edit or discard each one.",
      proposals: result.proposals.map((proposal) => ({
        proposal_id: proposal.id,
        summary: proposal.summary,
      })),
      newItemIds: Object.fromEntries(placeholderIds),
    };
  },
});

function assignPlaceholderIds(
  changes: ProposedChange[],
  context: ToolContext,
): Map<string, ItemId> {
  const refs = changes.flatMap((change) => (change.action === "create_item" ? [change.ref] : []));
  const reserved = context.inventory.allocateItemIds(refs.length);
  return new Map(refs.map((ref, index) => [ref, reserved[index] as ItemId]));
}

function resolveReference(reference: number | string, placeholderIds: Map<string, ItemId>): ItemId {
  if (typeof reference === "number") return reference;
  const resolved = placeholderIds.get(reference);
  if (resolved === undefined) throw new Error(`${reference} is not created in this batch`);
  return resolved;
}

function resolvePlacement(
  text: string | undefined,
  placeholderIds: Map<string, ItemId>,
): string | undefined {
  if (text === undefined) return undefined;
  return text.replace(/\$\d+/g, (placeholder) =>
    String(resolveReference(placeholder, placeholderIds)),
  );
}

function toOperation(
  change: ProposedChange,
  placeholderIds: Map<string, ItemId>,
): InventoryOperation {
  switch (change.action) {
    case "create_item":
      return {
        type: "create_item",
        item: {
          id: resolveReference(change.ref, placeholderIds),
          name: change.name,
          kind: change.kind ?? "item",
          tags: change.tags ?? [],
          sections: change.sections ?? [],
          volume: resolvePlacement(change.volume, placeholderIds) ?? "",
          matter: resolvePlacement(change.matter, placeholderIds) ?? "",
          contents: change.contents ?? "",
          notes: change.notes ?? "",
          photos: [],
          fields: change.fields ?? {},
        },
      };
    case "update_item":
      return {
        type: "update_item",
        itemId: resolveReference(change.item_id, placeholderIds),
        changes: itemChanges(change, placeholderIds),
      };
    case "delete_item":
      return {
        type: "delete_item",
        itemId: resolveReference(change.item_id, placeholderIds),
        reparentChildrenTo:
          change.move_children_to === undefined
            ? null
            : resolveReference(change.move_children_to, placeholderIds),
      };
    case "attach_photo":
      return {
        type: "attach_photo",
        itemId: resolveReference(change.item_id, placeholderIds),
        photoId: change.photo_id,
      };
    case "create_tag":
      return { type: "create_tag", tag: { name: change.tag, description: change.description } };
    case "create_section":
      return {
        type: "create_section",
        section: { name: change.section, description: change.description },
      };
  }
}

function itemChanges(
  change: Extract<ProposedChange, { action: "update_item" }>,
  placeholderIds: Map<string, ItemId>,
): ItemChanges {
  const changes: ItemChanges = {};
  if (change.name !== undefined) changes.name = change.name;
  if (change.kind !== undefined) changes.kind = change.kind;
  if (change.tags !== undefined) changes.tags = change.tags;
  if (change.sections !== undefined) changes.sections = change.sections;
  if (change.volume !== undefined) changes.volume = resolvePlacement(change.volume, placeholderIds);
  if (change.matter !== undefined) changes.matter = resolvePlacement(change.matter, placeholderIds);
  if (change.contents !== undefined) changes.contents = change.contents;
  if (change.notes !== undefined) changes.notes = change.notes;
  if (change.fields !== undefined) changes.fields = change.fields;
  return changes;
}

export const listProposalsTool = defineTool({
  name: "list_proposals",
  activityLabel: "Checking your decisions",
  description:
    "Lists the proposals in this chat with their status (pending, accepted, rejected) and, when the user " +
    "edited one before accepting, both the original and the final version.",
  schema: z.object({ status: z.enum(["pending", "accepted", "rejected", "all"]).optional() }),
  async execute(input, context) {
    const wanted = input.status ?? "all";
    return context.proposals
      .list(context.conversationId)
      .filter((proposal) => wanted === "all" || proposal.status === wanted)
      .map((proposal) => ({
        proposal_id: proposal.id,
        status: proposal.status,
        summary: proposal.summary,
        operation: proposal.operation,
        originalOperation: proposal.originalOperation ?? undefined,
        note: proposal.resolutionNote || undefined,
      }));
  },
});
