import type { ChatMessage } from "../../shared/domain/records.ts";

/** What an engine gets for one user turn. The user's message is already the last one in the conversation. */
export interface AssistantTurn {
  conversationId: string;
  /** Photos attached to the newest user message. */
  photoIds: string[];
  /** Short progress text shown in the chat while the engine works ("Searching the inventory"). */
  reportActivity: (status: string) => void;
}

export interface AssistantStatus {
  available: boolean;
  /** e.g. "Claude Code · claude.ai Max subscription" */
  description: string;
  /** Why the assistant cannot run, shown prominently in the app. */
  problem: string | null;
}

/**
 * Port for whatever produces the assistant's answers. The engine runs the
 * model and its tool loop; tools always go through the shared ToolRunner.
 */
export interface AssistantEngine {
  status(): AssistantStatus;
  /** Answers the newest user message, appending its reply to the conversation, and returns it. */
  runTurn(turn: AssistantTurn): Promise<ChatMessage>;
}
