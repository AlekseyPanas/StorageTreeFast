import { z } from "zod";
import type { InventoryService } from "../services/inventoryService.ts";
import type { ProposalService } from "../services/proposalService.ts";
import type { FeatureRequestService } from "../services/featureRequestService.ts";
import type { ConversationService } from "../services/conversationService.ts";

/** Services a tool may call. Tools reach the app only through these, like the HTTP API does. */
export interface ToolContext {
  conversationId: string;
  inventory: InventoryService;
  proposals: ProposalService;
  featureRequests: FeatureRequestService;
  conversations: ConversationService;
  /** Photos attached to the current user message, so the AI can attach them to items. */
  attachedPhotoIds: string[];
}

/** Tool description handed to the model: name, purpose and JSON Schema of the input. */
export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/** A tool the AI can call. Input is validated against `schema` before `execute` runs. */
export interface AgentTool<Schema extends z.ZodType = z.ZodType> {
  name: string;
  description: string;
  schema: Schema;
  /** Short progress label shown in the UI while the tool runs. */
  activityLabel: string;
  execute(input: z.infer<Schema>, context: ToolContext): Promise<unknown>;
}

export function defineTool<Schema extends z.ZodType>(tool: AgentTool<Schema>): AgentTool<Schema> {
  return tool;
}

export function toToolDefinition(tool: AgentTool): ToolDefinition {
  const { $schema: _ignored, ...inputSchema } = z.toJSONSchema(tool.schema) as Record<
    string,
    unknown
  >;
  return { name: tool.name, description: tool.description, inputSchema };
}
