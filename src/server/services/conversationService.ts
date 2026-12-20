import { randomUUID } from "node:crypto";
import type {
  ChatContentBlock,
  ChatMessage,
  ChatRole,
  Conversation,
} from "../../shared/domain/records.ts";
import type { StorageBackend } from "../storage/ports.ts";
import type { PersistenceQueue } from "./persistenceQueue.ts";

export interface NewMessage {
  role: ChatRole;
  blocks: ChatContentBlock[];
  providerPayload?: unknown;
  visible: boolean;
}

/** Chat conversations and their append-only message history. */
export class ConversationService {
  private readonly storage: StorageBackend;
  private readonly persistence: PersistenceQueue;
  private conversations: Conversation[] = [];
  private messagesByConversation = new Map<string, ChatMessage[]>();

  constructor(storage: StorageBackend, persistence: PersistenceQueue) {
    this.storage = storage;
    this.persistence = persistence;
  }

  async load(): Promise<void> {
    this.conversations = await this.storage.conversations.load();
    this.messagesByConversation = new Map();
    for (const message of await this.storage.messages.load()) {
      const messages = this.messagesByConversation.get(message.conversationId) ?? [];
      messages.push(message);
      this.messagesByConversation.set(message.conversationId, messages);
    }
    for (const messages of this.messagesByConversation.values()) {
      messages.sort((first, second) => first.sequence - second.sequence);
    }
  }

  list(): Conversation[] {
    return [...this.conversations].sort((first, second) =>
      second.updatedAt.localeCompare(first.updatedAt),
    );
  }

  get(conversationId: string): Conversation | undefined {
    return this.conversations.find((conversation) => conversation.id === conversationId);
  }

  create(title: string): Conversation {
    const now = new Date().toISOString();
    const conversation: Conversation = {
      id: randomUUID().slice(0, 12),
      title,
      createdAt: now,
      updatedAt: now,
    };
    this.conversations.push(conversation);
    this.saveConversations();
    return conversation;
  }

  rename(conversationId: string, title: string): void {
    const conversation = this.get(conversationId);
    if (!conversation) return;
    conversation.title = title;
    this.saveConversations();
  }

  messages(conversationId: string): ChatMessage[] {
    return this.messagesByConversation.get(conversationId) ?? [];
  }

  /** Appends messages in order; they are never edited afterwards. */
  append(conversationId: string, newMessages: NewMessage[]): ChatMessage[] {
    const existing = this.messagesByConversation.get(conversationId) ?? [];
    const now = new Date().toISOString();
    const created = newMessages.map<ChatMessage>((message, index) => ({
      id: randomUUID(),
      conversationId,
      sequence: existing.length + index,
      role: message.role,
      blocks: message.blocks,
      providerPayload: message.providerPayload ?? null,
      visible: message.visible,
      createdAt: now,
    }));
    existing.push(...created);
    this.messagesByConversation.set(conversationId, existing);

    const conversation = this.get(conversationId);
    if (conversation) conversation.updatedAt = now;
    this.saveConversations();
    void this.persistence.enqueueAppend(() => this.storage.messages.append(created));
    return created;
  }

  private saveConversations(): void {
    this.persistence.scheduleSnapshot("conversations", () =>
      this.storage.conversations.save(this.conversations),
    );
  }
}
