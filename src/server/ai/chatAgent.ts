import type { ChatContentBlock, ChatMessage, Proposal } from "../../shared/domain/records.ts";
import type { AppEvents } from "../services/appEvents.ts";
import type { ConversationService } from "../services/conversationService.ts";
import type { ProposalService } from "../services/proposalService.ts";
import { ConflictError } from "../services/serviceErrors.ts";
import type { AssistantEngine, AssistantStatus } from "./assistantEngine.ts";

const TITLE_LENGTH = 60;
const DECISION_REPORT_HEADER = "[Update on your earlier proposals]";

export interface ChatAgentDependencies {
  engine: AssistantEngine;
  proposals: ProposalService;
  conversations: ConversationService;
  events: AppEvents;
}

export interface ChatTurnResult {
  conversationId: string;
  reply: ChatMessage;
  proposals: Proposal[];
}

/**
 * The chat front door: records the user's message (with context the AI needs,
 * like decisions on its earlier proposals), lets the engine answer, and
 * reports which proposals the turn produced.
 */
export class ChatAgent {
  private readonly dependencies: ChatAgentDependencies;
  private readonly busyConversations = new Set<string>();

  constructor(dependencies: ChatAgentDependencies) {
    this.dependencies = dependencies;
  }

  status(): AssistantStatus {
    return this.dependencies.engine.status();
  }

  isAvailable(): boolean {
    return this.status().available;
  }

  async send(
    conversationId: string | null,
    text: string,
    photoIds: string[],
  ): Promise<ChatTurnResult> {
    const { conversations, proposals, engine, events } = this.dependencies;
    const conversation =
      (conversationId && conversations.get(conversationId)) ||
      conversations.create(titleFrom(text));
    if (this.busyConversations.has(conversation.id)) {
      throw new ConflictError("This chat is still answering the previous message");
    }

    this.busyConversations.add(conversation.id);
    const reportActivity = (status: string) =>
      events.emit("chat-activity", { conversationId: conversation.id, status });
    try {
      const proposalCountBefore = proposals.list(conversation.id).length;
      conversations.append(conversation.id, [
        { role: "user", blocks: this.userBlocks(conversation.id, text, photoIds), visible: true },
      ]);
      const reply = await engine.runTurn({
        conversationId: conversation.id,
        photoIds,
        reportActivity,
      });
      return {
        conversationId: conversation.id,
        reply,
        proposals: proposals.list(conversation.id).slice(proposalCountBefore),
      };
    } finally {
      this.busyConversations.delete(conversation.id);
      reportActivity("");
    }
  }

  /** The user's text plus model-only context: photo ids and decisions on earlier proposals. */
  private userBlocks(conversationId: string, text: string, photoIds: string[]): ChatContentBlock[] {
    const blocks: ChatContentBlock[] = [];
    const decisions = this.decisionReport(conversationId);
    if (decisions) blocks.push({ type: "text", text: decisions, audience: "model" });

    for (const photoId of photoIds) blocks.push({ type: "image", photoId });
    if (photoIds.length > 0) {
      blocks.push({
        type: "text",
        text: `[Attached photo ids: ${photoIds.join(", ")}]`,
        audience: "model",
      });
    }
    blocks.push({ type: "text", text: text || "(photo only)" });
    return blocks;
  }

  /** Decisions on proposals the AI has not been told about yet (each one is reported exactly once). */
  private decisionReport(conversationId: string): string {
    const earlierReports = this.dependencies.conversations
      .messages(conversationId)
      .flatMap((message) => message.blocks)
      .filter(
        (block) =>
          block.type === "text" &&
          block.audience === "model" &&
          block.text.startsWith(DECISION_REPORT_HEADER),
      )
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("\n");

    const resolved = this.dependencies.proposals
      .resolved(conversationId)
      .filter((proposal) => !earlierReports.includes(`- ${proposal.id} `));
    if (resolved.length === 0) return "";

    const lines = resolved.map((proposal) => {
      const edited = proposal.originalOperation
        ? ` (user edited it first; final version: ${JSON.stringify(proposal.operation)})`
        : "";
      const note = proposal.resolutionNote ? ` Note: ${proposal.resolutionNote}` : "";
      return `- ${proposal.id} "${proposal.summary}": ${proposal.status}${edited}.${note}`;
    });
    return `${DECISION_REPORT_HEADER}\n${lines.join("\n")}`;
  }
}

function titleFrom(text: string): string {
  const plain = text.replace(/@\[([^\]]+)\]\(#\d+\)/g, "$1").trim();
  return plain.length > TITLE_LENGTH ? `${plain.slice(0, TITLE_LENGTH - 1)}…` : plain || "New chat";
}
