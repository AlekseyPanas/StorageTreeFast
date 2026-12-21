import { EventEmitter } from "node:events";
import type { PersistenceStatus } from "./persistenceQueue.ts";

export interface AppEventPayloads {
  "inventory-changed": { version: number };
  "proposals-changed": { conversationId: string };
  "chat-activity": { conversationId: string; status: string };
  "storage-status": PersistenceStatus;
}

export type AppEventName = keyof AppEventPayloads;

/** Typed in-process event bus; the HTTP layer relays these to browsers over SSE. */
export class AppEvents {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  emit<Name extends AppEventName>(name: Name, payload: AppEventPayloads[Name]): void {
    this.emitter.emit(name, payload);
  }

  subscribe<Name extends AppEventName>(
    name: Name,
    listener: (payload: AppEventPayloads[Name]) => void,
  ): () => void {
    this.emitter.on(name, listener);
    return () => this.emitter.off(name, listener);
  }
}
