import { randomBytes } from "node:crypto";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { ToolRunner } from "../../ai/toolRunner.ts";
import type { PhotoStore } from "../../storage/ports.ts";

export const MCP_SERVER_NAME = "storagetree";
const VIEW_PHOTO_TOOL = "view_photo";

interface OpenTurn {
  conversationId: string;
  photoIds: string[];
  onToolCall: (toolName: string) => void;
}

/**
 * Serves the assistant's tools over MCP (streamable HTTP) to a Claude Code
 * process. Each chat turn gets its own random token in the URL, which binds
 * every tool call to that turn's conversation and stops working afterwards.
 */
export class McpToolGateway {
  private readonly toolRunner: ToolRunner;
  private readonly photos: PhotoStore;
  private readonly openTurns = new Map<string, OpenTurn>();

  constructor(toolRunner: ToolRunner, photos: PhotoStore) {
    this.toolRunner = toolRunner;
    this.photos = photos;
  }

  openTurn(turn: OpenTurn): string {
    const token = randomBytes(24).toString("base64url");
    this.openTurns.set(token, turn);
    return token;
  }

  closeTurn(token: string): void {
    this.openTurns.delete(token);
  }

  /** Handles one MCP HTTP request. Stateless: a fresh protocol server per request. */
  async handle(token: string, request: Request): Promise<Response> {
    const turn = this.openTurns.get(token);
    if (!turn) return new Response("This assistant turn is over", { status: 404 });

    const server = this.createServer(turn);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    return transport.handleRequest(request);
  }

  private createServer(turn: OpenTurn): Server {
    const server = new Server(
      { name: MCP_SERVER_NAME, version: "1.0.0" },
      { capabilities: { tools: {} } },
    );

    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [...this.toolRunner.definitions(), viewPhotoDefinition()].map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema as { type: "object" },
      })),
    }));

    server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: input } = request.params;
      turn.onToolCall(name);
      if (name === VIEW_PHOTO_TOOL) return this.viewPhoto(String(input?.photo_id ?? ""));

      const context = this.toolRunner.contextFor(turn.conversationId, turn.photoIds);
      const result = await this.toolRunner.run(name, input, context);
      return { content: [{ type: "text" as const, text: result.output }], isError: result.isError };
    });
    return server;
  }

  private async viewPhoto(photoId: string) {
    try {
      const photo = await this.photos.read(photoId);
      return {
        content: [
          {
            type: "image" as const,
            data: photo.bytes.toString("base64"),
            mimeType: photo.mimeType,
          },
        ],
      };
    } catch {
      return {
        content: [{ type: "text" as const, text: `No photo with id ${photoId}` }],
        isError: true,
      };
    }
  }
}

function viewPhotoDefinition() {
  return {
    name: VIEW_PHOTO_TOOL,
    description:
      "Shows a stored photo by id: one the user attached earlier in the chat, or one of an item's photos " +
      "(get_item lists photo ids).",
    inputSchema: {
      type: "object",
      properties: { photo_id: { type: "string" } },
      required: ["photo_id"],
    },
  };
}
