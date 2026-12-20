import type { ConversationService } from "../services/conversationService.ts";
import type { FeatureRequestService } from "../services/featureRequestService.ts";
import type { InventoryService } from "../services/inventoryService.ts";
import type { ProposalService } from "../services/proposalService.ts";
import {
  type AgentTool,
  toToolDefinition,
  type ToolContext,
  type ToolDefinition,
} from "./agentTool.ts";

const MAX_TOOL_OUTPUT_CHARACTERS = 20_000;

export interface ToolRunResult {
  output: string;
  isError: boolean;
}

export interface ToolServices {
  inventory: InventoryService;
  proposals: ProposalService;
  featureRequests: FeatureRequestService;
  conversations: ConversationService;
}

/** Validates and runs the assistant's tools, whichever engine or protocol calls them. */
export class ToolRunner {
  private readonly toolsByName: Map<string, AgentTool>;
  private readonly services: ToolServices;

  constructor(tools: AgentTool[], services: ToolServices) {
    this.toolsByName = new Map(tools.map((tool) => [tool.name, tool]));
    this.services = services;
  }

  definitions(): ToolDefinition[] {
    return [...this.toolsByName.values()].map(toToolDefinition);
  }

  activityLabelOf(toolName: string): string {
    return this.toolsByName.get(toolName)?.activityLabel ?? "Working";
  }

  contextFor(conversationId: string, attachedPhotoIds: string[]): ToolContext {
    return { ...this.services, conversationId, attachedPhotoIds };
  }

  async run(toolName: string, input: unknown, context: ToolContext): Promise<ToolRunResult> {
    const tool = this.toolsByName.get(toolName);
    if (!tool) return errorResult(`Unknown tool ${toolName}`);

    const parsed = tool.schema.safeParse(input ?? {});
    if (!parsed.success) return errorResult(`Invalid input: ${parsed.error.message}`);

    try {
      const output = JSON.stringify(await tool.execute(parsed.data, context));
      return { output: truncate(output), isError: false };
    } catch (error) {
      return errorResult(error instanceof Error ? error.message : String(error));
    }
  }
}

function errorResult(message: string): ToolRunResult {
  return { output: JSON.stringify({ error: message }), isError: true };
}

function truncate(output: string): string {
  return output.length <= MAX_TOOL_OUTPUT_CHARACTERS
    ? output
    : `${output.slice(0, MAX_TOOL_OUTPUT_CHARACTERS)}... [truncated; narrow the request]`;
}
