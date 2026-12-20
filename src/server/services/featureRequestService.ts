import { randomUUID } from "node:crypto";
import type { FeatureRequest, FeatureRequestStatus } from "../../shared/domain/records.ts";
import type { StorageBackend } from "../storage/ports.ts";
import type { PersistenceQueue } from "./persistenceQueue.ts";
import { NotFoundError } from "./serviceErrors.ts";

/** Feature requests recorded from chat, kept in storage so a developer (or Claude) can pick them up. */
export class FeatureRequestService {
  private readonly storage: StorageBackend;
  private readonly persistence: PersistenceQueue;
  private requests: FeatureRequest[] = [];

  constructor(storage: StorageBackend, persistence: PersistenceQueue) {
    this.storage = storage;
    this.persistence = persistence;
  }

  async load(): Promise<void> {
    this.requests = await this.storage.featureRequests.load();
  }

  list(): FeatureRequest[] {
    return [...this.requests].sort((first, second) =>
      second.createdAt.localeCompare(first.createdAt),
    );
  }

  create(
    draft: Pick<FeatureRequest, "title" | "request" | "context" | "conversationId">,
  ): FeatureRequest {
    const request: FeatureRequest = {
      ...draft,
      id: `FR-${String(this.requests.length + 1).padStart(3, "0")}-${randomUUID().slice(0, 4)}`,
      status: "open",
      createdAt: new Date().toISOString(),
    };
    this.requests.push(request);
    this.save();
    return request;
  }

  updateStatus(requestId: string, status: FeatureRequestStatus): FeatureRequest {
    const request = this.requests.find((candidate) => candidate.id === requestId);
    if (!request) throw new NotFoundError(`Feature request ${requestId} not found`);
    request.status = status;
    this.save();
    return request;
  }

  private save(): void {
    this.persistence.scheduleSnapshot("feature-requests", () =>
      this.storage.featureRequests.save(this.requests),
    );
  }
}
