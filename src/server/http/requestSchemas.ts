import { z } from "zod";

/** Runtime validation of request bodies; mirrors the shared TypeScript contracts. */

const fieldValue = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const itemKind = z.enum(["place", "item", "category"]);

const newItem = z.object({
  id: z.number().int().nonnegative(),
  name: z.string(),
  kind: itemKind,
  tags: z.array(z.string()),
  sections: z.array(z.string()).optional(),
  volume: z.string(),
  matter: z.string(),
  contents: z.string(),
  notes: z.string(),
  photos: z.array(z.string()),
  fields: z.record(z.string(), fieldValue),
});

const itemChanges = z.object({
  name: z.string().optional(),
  kind: itemKind.optional(),
  tags: z.array(z.string()).optional(),
  sections: z.array(z.string()).optional(),
  volume: z.string().optional(),
  matter: z.string().optional(),
  contents: z.string().optional(),
  notes: z.string().optional(),
  photos: z.array(z.string()).optional(),
  fields: z.record(z.string(), fieldValue).optional(),
});

export const operationSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("create_item"), item: newItem }),
  z.object({ type: z.literal("update_item"), itemId: z.number().int(), changes: itemChanges }),
  z.object({
    type: z.literal("delete_item"),
    itemId: z.number().int(),
    reparentChildrenTo: z.number().int().nullable(),
  }),
  z.object({ type: z.literal("attach_photo"), itemId: z.number().int(), photoId: z.string() }),
  z.object({
    type: z.literal("create_field"),
    key: z.string(),
    label: z.string(),
    fieldType: z.enum(["boolean", "text", "number"]),
    defaultValue: fieldValue,
  }),
  z.object({ type: z.literal("delete_field"), key: z.string() }),
  z.object({
    type: z.literal("create_tag"),
    tag: z.object({ name: z.string(), description: z.string() }),
  }),
  z.object({
    type: z.literal("create_section"),
    section: z.object({ name: z.string(), description: z.string() }),
    position: z.number().int().nonnegative().optional(),
  }),
  z.object({
    type: z.literal("update_section"),
    name: z.string(),
    changes: z.object({ name: z.string().optional(), description: z.string().optional() }),
    position: z.number().int().nonnegative().optional(),
  }),
  z.object({ type: z.literal("delete_section"), name: z.string() }),
]);

export const operationsRequestSchema = z.object({ operations: z.array(operationSchema).min(1) });

export const chatRequestSchema = z.object({
  conversationId: z.string().nullable(),
  text: z.string().max(20_000),
  photoIds: z.array(z.string()).max(8),
});

export const proposalDecisionSchema = z.object({ operation: operationSchema.optional() });

export const featureRequestStatusSchema = z.object({
  status: z.enum(["open", "in-progress", "done", "declined"]),
});
