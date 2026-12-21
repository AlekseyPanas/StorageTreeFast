/** Shapes exchanged between the HTTP API and the web client. */

import type {
  FieldDefinition,
  Item,
  ItemId,
  SectionDefinition,
  TagDefinition,
} from "../domain/item.ts";
import type { InventoryOperation } from "../domain/operations.ts";
import type {
  ChatContentBlock,
  Conversation,
  FeatureRequest,
  HistoryEntry,
  Proposal,
} from "../domain/records.ts";
import type { ValidationIssue } from "../domain/validation.ts";

export interface ParentLinkView {
  parentId: ItemId;
  relation: "volume" | "matter";
  uncertain: boolean;
  spread: boolean;
}

export interface ItemView extends Item {
  parents: ParentLinkView[];
  /** Volume placement rendered with names, e.g. "CA, CALI OUTLETS?". */
  volumeLabel: string;
  matterLabel: string;
}

export interface StorageStatusView {
  description: string;
  pendingWrites: number;
  lastError: string | null;
  lastSavedAt: string | null;
}

export interface InventorySnapshot {
  version: number;
  items: ItemView[];
  fields: FieldDefinition[];
  tags: TagDefinition[];
  /** In display order. */
  sections: SectionDefinition[];
  issues: ValidationIssue[];
  storage: StorageStatusView;
  semanticSearchAvailable: boolean;
  assistant: AssistantStatusView;
}

export interface AssistantStatusView {
  available: boolean;
  description: string;
  /** Why the assistant cannot run (e.g. not signed in with the subscription). */
  problem: string | null;
}

export interface SearchHitView {
  itemId: ItemId;
  score: number;
  matchedBy: ("keyword" | "meaning")[];
}

export interface SearchResponse {
  query: string;
  hits: SearchHitView[];
  semanticAvailable: boolean;
}

export interface OperationsRequest {
  operations: InventoryOperation[];
}

export type OperationsResponse =
  | { ok: true; summaries: string[]; version: number }
  | { ok: false; errors: ValidationIssue[]; message: string };

export interface ChatMessageView {
  id: string;
  role: "user" | "assistant";
  blocks: ChatContentBlock[];
  createdAt: string;
}

export interface ConversationView {
  conversation: Conversation;
  messages: ChatMessageView[];
  proposals: Proposal[];
}

export interface ChatRequest {
  conversationId: string | null;
  text: string;
  photoIds: string[];
}

export interface ChatResponse {
  conversationId: string;
  reply: ChatMessageView;
  proposals: Proposal[];
}

export interface ProposalDecisionRequest {
  /** When present, the edited operation to apply instead of the original. */
  operation?: InventoryOperation;
}

export interface ProposalDecisionResponse {
  proposal: Proposal;
  errors: ValidationIssue[];
}

export interface FeatureRequestsResponse {
  featureRequests: FeatureRequest[];
}

export interface HistoryResponse {
  entries: HistoryEntry[];
}

export interface ConnectInfo {
  urls: string[];
  /** URL including the pairing token, for the QR code. */
  pairingUrl: string;
  qrSvg: string;
}

/** Server-sent event names. */
export const SERVER_EVENTS = {
  inventoryChanged: "inventory-changed",
  proposalsChanged: "proposals-changed",
  chatActivity: "chat-activity",
  storageStatus: "storage-status",
} as const;
