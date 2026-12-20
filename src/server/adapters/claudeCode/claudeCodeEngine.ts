import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import type { ChatContentBlock, ChatMessage } from "../../../shared/domain/records.ts";
import type { AssistantEngine, AssistantStatus, AssistantTurn } from "../../ai/assistantEngine.ts";
import { expandMentionsForModel } from "../../ai/mentions.ts";
import type { ToolRunner } from "../../ai/toolRunner.ts";
import type { ConversationService } from "../../services/conversationService.ts";
import type { PhotoStore } from "../../storage/ports.ts";
import { MCP_SERVER_NAME, type McpToolGateway } from "../mcp/mcpToolGateway.ts";
import { runClaudeProcess } from "./claudeCodeProcess.ts";
import { SubscriptionAuthError, type SubscriptionAuthGuard } from "./subscriptionAuthGuard.ts";

export interface ClaudeCodeEngineOptions {
  /** The CLI and any fixed leading arguments. */
  command: string[];
  /** Model alias or name passed to --model; null keeps the CLI's default. */
  model: string | null;
  effort: string | null;
  /** Empty folder the CLI runs in, so its sessions are kept apart from any project. */
  workingDirectory: string;
  /** Base URL of this app's MCP endpoint, e.g. http://127.0.0.1:4780/mcp */
  mcpBaseUrl: string;
  /** Header the app's access control requires for writes. */
  clientHeaders: Record<string, string>;
  turnTimeoutMilliseconds: number;
}

export interface ClaudeCodeEngineDependencies {
  conversations: ConversationService;
  photos: PhotoStore;
  toolGateway: McpToolGateway;
  toolRunner: ToolRunner;
  authGuard: SubscriptionAuthGuard;
  systemPrompt: () => string;
}

/** Marks assistant messages produced here; carries the Claude Code session to resume. */
const PAYLOAD_ENGINE = "claude-code";
const RECAP_MESSAGE_LIMIT = 30;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_INLINE_IMAGE_BYTES = 3_500_000;
const USAGE_LIMIT_PATTERN = /usage limit|limit reached|out of extra usage/i;
const MISSING_SESSION_PATTERN = /no conversation found|session.*not found/i;

interface EnginePayload {
  engine: typeof PAYLOAD_ENGINE;
  sessionId: string;
}

interface RunOutcome {
  text: string | null;
  errorDetail: string;
}

/**
 * Answers chat turns by running the local Claude Code CLI (`claude -p`) under
 * the user's claude.ai subscription. Built-in tools are switched off; the only
 * tools are the app's own, reached through the MCP gateway. Billing safety:
 * the environment is scrubbed of API credentials, the login is verified with
 * `claude auth status`, and a run that reports any API key source is killed
 * before it can answer.
 */
export class ClaudeCodeEngine implements AssistantEngine {
  private readonly options: ClaudeCodeEngineOptions;
  private readonly dependencies: ClaudeCodeEngineDependencies;

  constructor(options: ClaudeCodeEngineOptions, dependencies: ClaudeCodeEngineDependencies) {
    this.options = options;
    this.dependencies = dependencies;
  }

  status(): AssistantStatus {
    const subscription = this.dependencies.authGuard.current();
    return {
      available: subscription.ok,
      description: subscription.ok ? `Claude Code · ${subscription.plan}` : "Claude Code",
      problem: subscription.problem,
    };
  }

  async runTurn(turn: AssistantTurn): Promise<ChatMessage> {
    await this.dependencies.authGuard.ensureSubscription();
    await mkdir(this.options.workingDirectory, { recursive: true });

    const previousSessionId = this.latestSessionId(turn.conversationId);
    let sessionId = previousSessionId ?? randomUUID();
    let outcome = await this.runOnce(turn, sessionId, previousSessionId !== null, false);

    // The CLI may have lost the session (another machine, cleaned up): start fresh with a recap.
    if (
      outcome.text === null &&
      previousSessionId &&
      MISSING_SESSION_PATTERN.test(outcome.errorDetail)
    ) {
      sessionId = randomUUID();
      outcome = await this.runOnce(turn, sessionId, false, true);
    }
    if (outcome.text === null) throw new Error(friendlyFailure(outcome.errorDetail));

    const payload: EnginePayload = { engine: PAYLOAD_ENGINE, sessionId };
    const [reply] = this.dependencies.conversations.append(turn.conversationId, [
      {
        role: "assistant",
        blocks: [{ type: "text", text: outcome.text }],
        providerPayload: payload,
        visible: true,
      },
    ]);
    return reply as ChatMessage;
  }

  private async runOnce(
    turn: AssistantTurn,
    sessionId: string,
    resume: boolean,
    includeRecap: boolean,
  ): Promise<RunOutcome> {
    const { toolGateway, toolRunner } = this.dependencies;
    const turnToken = toolGateway.openTurn({
      conversationId: turn.conversationId,
      photoIds: turn.photoIds,
      onToolCall: (toolName) => turn.reportActivity(toolRunner.activityLabelOf(toolName)),
    });

    // Filled in by the event callback while the process runs.
    const observed: { text: string | null; errorDetail: string; billingProblem: string | null } = {
      text: null,
      errorDetail: "",
      billingProblem: null,
    };
    try {
      turn.reportActivity("Thinking");
      const result = await runClaudeProcess({
        command: this.options.command,
        args: this.arguments(sessionId, resume, turnToken),
        stdin: await this.userMessageLine(turn.conversationId, includeRecap),
        workingDirectory: this.options.workingDirectory,
        timeoutMilliseconds: this.options.turnTimeoutMilliseconds,
        onEvent: (event) => {
          observed.billingProblem = billingProblemIn(event);
          if (observed.billingProblem) return "stop";
          if (event.type === "result") {
            if (event.is_error || typeof event.result !== "string")
              observed.errorDetail = describeResultError(event);
            else observed.text = event.result;
          }
          return "continue";
        },
      });
      if (observed.billingProblem) {
        this.dependencies.authGuard.reportProblem(observed.billingProblem);
        throw new SubscriptionAuthError(observed.billingProblem);
      }
      if (result.timedOut) observed.errorDetail = "Claude Code took too long and was stopped.";
      else if (observed.text === null && !observed.errorDetail) {
        observed.errorDetail = result.stderr || `Claude Code exited with code ${result.exitCode}`;
      }
    } finally {
      toolGateway.closeTurn(turnToken);
    }
    return { text: observed.text, errorDetail: observed.errorDetail };
  }

  private arguments(sessionId: string, resume: boolean, turnToken: string): string[] {
    const mcpConfig = {
      mcpServers: {
        [MCP_SERVER_NAME]: {
          type: "http",
          url: `${this.options.mcpBaseUrl}/${turnToken}`,
          headers: this.options.clientHeaders,
        },
      },
    };
    const args = [
      "-p",
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--verbose",
      "--system-prompt",
      this.dependencies.systemPrompt(),
      // No built-in tools (no shell, no files, no web): only the app's own tools below.
      "--tools",
      "",
      // Ignore user and project settings, so no hook or apiKeyHelper can change auth or behaviour.
      "--setting-sources",
      "",
      "--strict-mcp-config",
      "--mcp-config",
      JSON.stringify(mcpConfig),
      "--allowedTools",
      `mcp__${MCP_SERVER_NAME}`,
      "--permission-mode",
      "dontAsk",
      resume ? "--resume" : "--session-id",
      sessionId,
    ];
    if (this.options.model) args.push("--model", this.options.model);
    if (this.options.effort) args.push("--effort", this.options.effort);
    return args;
  }

  /** The newest user message as one stream-json line, images inline. */
  private async userMessageLine(conversationId: string, includeRecap: boolean): Promise<string> {
    const messages = this.dependencies.conversations.messages(conversationId);
    const newest = messages.at(-1);
    if (!newest || newest.role !== "user") throw new Error("No user message to answer");

    const content: Record<string, unknown>[] = [];
    if (includeRecap) content.push({ type: "text", text: recapOf(messages.slice(0, -1)) });
    for (const block of newest.blocks) {
      const converted = await this.contentBlock(block);
      if (converted) content.push(converted);
    }
    return `${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`;
  }

  private async contentBlock(block: ChatContentBlock): Promise<Record<string, unknown> | null> {
    if (block.type === "text") return { type: "text", text: expandMentionsForModel(block.text) };
    if (block.type !== "image") return null;

    const photo = await this.dependencies.photos.read(block.photoId).catch(() => null);
    if (!photo || !IMAGE_TYPES.has(photo.mimeType) || photo.bytes.length > MAX_INLINE_IMAGE_BYTES) {
      return {
        type: "text",
        text: `[Photo ${block.photoId} could not be shown: unsupported format or too large]`,
      };
    }
    return {
      type: "image",
      source: { type: "base64", media_type: photo.mimeType, data: photo.bytes.toString("base64") },
    };
  }

  private latestSessionId(conversationId: string): string | null {
    const messages = this.dependencies.conversations.messages(conversationId);
    for (let index = messages.length - 1; index >= 0; index--) {
      const payload = messages[index]?.providerPayload as Partial<EnginePayload> | null;
      if (payload?.engine === PAYLOAD_ENGINE && payload.sessionId) return payload.sessionId;
    }
    return null;
  }
}

/** Any API key source at all means the run would not be billed to the subscription. */
function billingProblemIn(event: Record<string, unknown>): string | null {
  if (event.type !== "system" || event.subtype !== "init") return null;
  const source = event.apiKeySource;
  if (source === undefined || source === null || source === "none") return null;
  return (
    `Refused: Claude Code reported it would authenticate with an API key ("${String(source)}") instead of your ` +
    "claude.ai subscription. Remove that key from your environment and Claude Code settings, then restart the app."
  );
}

function describeResultError(event: Record<string, unknown>): string {
  return [event.subtype, event.result, event.api_error_status]
    .filter(Boolean)
    .map(String)
    .join(": ");
}

function friendlyFailure(detail: string): string {
  if (USAGE_LIMIT_PATTERN.test(detail))
    return `Your Claude subscription usage limit is reached; try again later. (${detail})`;
  return `The assistant failed: ${detail.slice(0, 500)}`;
}

/** Plain transcript of earlier visible messages, used when a session has to be restarted. */
function recapOf(messages: ChatMessage[]): string {
  const lines = messages
    .filter((message) => message.visible)
    .slice(-RECAP_MESSAGE_LIMIT)
    .map((message) => {
      const text = message.blocks
        .map((block) => (block.type === "text" && block.audience !== "model" ? block.text : ""))
        .join(" ")
        .trim();
      return `${message.role === "user" ? "User" : "Assistant"}: ${text}`;
    });
  return `[Earlier in this chat (the previous session could not be resumed)]\n${lines.join("\n")}`;
}
