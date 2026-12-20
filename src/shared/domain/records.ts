/**
 * Records other than items that the app persists: AI proposals, chat history,
 * feature requests and the change log.
 */

import type { ChangeSource, InventoryOperation } from "./operations.ts";

export type ProposalStatus = "pending" | "accepted" | "rejected";

export interface Proposal {
  id: string;
  conversationId: string;
  /** The operation that will be applied on accept (possibly edited by the user). */
  operation: InventoryOperation;
  /** What the AI originally proposed, kept when the user edits so the AI can learn from it. */
  originalOperation: InventoryOperation | null;
  /** One line, human readable description of the change. */
  summary: string;
  /** Why the AI thinks this is what the user meant. */
  reason: string;
  status: ProposalStatus;
  /** Set when the outcome needs explaining, e.g. why an accept failed validation. */
  resolutionNote: string;
  createdAt: string;
  resolvedAt: string;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export type ChatRole = "user" | "assistant";

export interface ItemMention {
  itemId: number;
  label: string;
}

/** Provider independent content of one chat message. */
export type ChatContentBlock =
  /** `audience: "model"` marks context injected for the AI that the transcript hides. */
  | { type: "text"; text: string; audience?: "model" }
  | { type: "image"; photoId: string }
  | { type: "tool_call"; callId: string; toolName: string; input: unknown }
  | { type: "tool_result"; callId: string; output: string; isError: boolean };

export interface ChatMessage {
  id: string;
  conversationId: string;
  sequence: number;
  role: ChatRole;
  blocks: ChatContentBlock[];
  /**
   * Opaque provider payload (e.g. raw assistant content including thinking blocks)
   * that the model adapter needs to replay history exactly. Never shown to users.
   */
  providerPayload: unknown;
  /** True for messages the user should see in the chat transcript. */
  visible: boolean;
  createdAt: string;
}

export type FeatureRequestStatus = "open" | "in-progress" | "done" | "declined";

export interface FeatureRequest {
  id: string;
  title: string;
  /** What the user asked for, close to their own words. */
  request: string;
  /** Context the AI gathered: what it tried, what went wrong, relevant items. */
  context: string;
  status: FeatureRequestStatus;
  conversationId: string;
  createdAt: string;
}

export interface HistoryEntry {
  id: string;
  timestamp: string;
  source: ChangeSource;
  operation: InventoryOperation;
  /** JSON snapshot of the affected item before the change, when there was one. */
  before: string;
  summary: string;
}
