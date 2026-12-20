import { randomUUID } from "node:crypto";
import type { ItemId } from "../../shared/domain/item.ts";
import type { InventoryOperation } from "../../shared/domain/operations.ts";
import type { Proposal } from "../../shared/domain/records.ts";
import type { ValidationIssue } from "../../shared/domain/validation.ts";
import { createdItemIdOf, referencedItemIdsOf } from "../domain/operationReferences.ts";
import type { StorageBackend } from "../storage/ports.ts";
import { ConflictError, NotFoundError } from "./serviceErrors.ts";
import type { AppEvents } from "./appEvents.ts";
import type { InventoryService } from "./inventoryService.ts";
import type { PersistenceQueue } from "./persistenceQueue.ts";

export interface ProposalDraft {
  operation: InventoryOperation;
  summary: string;
  reason: string;
}

export type ProposalBatchResult =
  { ok: true; proposals: Proposal[] } | { ok: false; message: string; errors: ValidationIssue[] };

export interface DecisionResult {
  proposal: Proposal;
  errors: ValidationIssue[];
}

/**
 * AI-prepared edits awaiting the user's approval. Proposals are validated when
 * created (so the AI can fix mistakes before the user sees them) and again on
 * accept, because the inventory may have changed in between.
 */
export class ProposalService {
  private readonly storage: StorageBackend;
  private readonly inventoryService: InventoryService;
  private readonly persistence: PersistenceQueue;
  private readonly events: AppEvents;
  private proposals: Proposal[] = [];
  /** Proposals being applied right now, so a double tap cannot apply one twice. */
  private readonly applying = new Set<string>();

  constructor(
    storage: StorageBackend,
    inventoryService: InventoryService,
    persistence: PersistenceQueue,
    events: AppEvents,
  ) {
    this.storage = storage;
    this.inventoryService = inventoryService;
    this.persistence = persistence;
    this.events = events;
  }

  async load(): Promise<void> {
    this.proposals = await this.storage.proposals.load();
    // Ids promised to any proposal, even a discarded one, are never handed out again.
    this.inventoryService.observeItemIds(
      this.proposals
        .map((proposal) => createdItemIdOf(proposal.operation))
        .filter((itemId): itemId is ItemId => itemId !== null),
    );
  }

  list(conversationId?: string): Proposal[] {
    return conversationId
      ? this.proposals.filter((proposal) => proposal.conversationId === conversationId)
      : [...this.proposals];
  }

  pending(): Proposal[] {
    return this.proposals.filter((proposal) => proposal.status === "pending");
  }

  get(proposalId: string): Proposal {
    const proposal = this.proposals.find((candidate) => candidate.id === proposalId);
    if (!proposal) throw new NotFoundError(`Proposal ${proposalId} not found`);
    return proposal;
  }

  /**
   * Validates a batch on top of the pending proposals (so new proposals may refer
   * to items that earlier proposals will create) and stores it if valid. Pending
   * proposals that no longer apply are skipped rather than spoiling the base.
   */
  createBatch(conversationId: string, drafts: ProposalDraft[]): ProposalBatchResult {
    let base = this.inventoryService.current();
    for (const proposal of this.pending()) {
      const step = this.inventoryService.preview([proposal.operation], base);
      if (step.ok && step.candidate) base = step.candidate;
    }

    const check = this.inventoryService.preview(
      drafts.map((draft) => draft.operation),
      base,
    );
    if (!check.ok) return { ok: false, message: check.message, errors: check.errors };

    const now = new Date().toISOString();
    const created = drafts.map<Proposal>((draft) => ({
      id: randomUUID().slice(0, 8),
      conversationId,
      operation: draft.operation,
      originalOperation: null,
      summary: draft.summary,
      reason: draft.reason,
      status: "pending",
      resolutionNote: "",
      createdAt: now,
      resolvedAt: "",
    }));
    this.proposals.push(...created);
    this.changed(conversationId);
    return { ok: true, proposals: created };
  }

  /** Replaces a pending proposal's operation with the user's edited version. */
  edit(proposalId: string, operation: InventoryOperation): Proposal {
    const proposal = this.requirePending(proposalId);
    if (!proposal.originalOperation) proposal.originalOperation = proposal.operation;
    proposal.operation = operation;
    this.changed(proposal.conversationId);
    return proposal;
  }

  async accept(proposalId: string, editedOperation?: InventoryOperation): Promise<DecisionResult> {
    const proposal = this.requirePending(proposalId);
    if (this.applying.has(proposalId))
      throw new ConflictError(`Proposal ${proposalId} is already being applied`);
    if (editedOperation) this.edit(proposalId, editedOperation);

    this.applying.add(proposalId);
    try {
      const result = await this.inventoryService.execute([proposal.operation], "ai-proposal");
      if (!result.ok) {
        proposal.resolutionNote = `Could not apply: ${result.message}`;
        this.changed(proposal.conversationId);
        return { proposal, errors: result.errors };
      }
      this.resolve(proposal, "accepted", "");
      return { proposal, errors: [] };
    } finally {
      this.applying.delete(proposalId);
    }
  }

  /** Discards a proposal, and any pending proposal that depends on the item it would have created. */
  reject(proposalId: string, note = ""): Proposal {
    const proposal = this.requirePending(proposalId);
    this.resolve(proposal, "rejected", note);

    const discardedItemId = createdItemIdOf(proposal.operation);
    if (discardedItemId !== null) {
      for (const dependent of this.pending()) {
        if (referencedItemIdsOf(dependent.operation).has(discardedItemId)) {
          this.reject(dependent.id, `Discarded because "${proposal.summary}" was discarded`);
        }
      }
    }
    return proposal;
  }

  /** Accepts every pending proposal of a conversation in creation order, stopping at the first failure. */
  async acceptAll(conversationId: string): Promise<DecisionResult[]> {
    const results: DecisionResult[] = [];
    for (const proposal of this.pending().filter(
      (candidate) => candidate.conversationId === conversationId,
    )) {
      const result = await this.accept(proposal.id);
      results.push(result);
      if (result.errors.length > 0 || result.proposal.status !== "accepted") break;
    }
    return results;
  }

  /** Every decided proposal of a conversation, oldest first. */
  resolved(conversationId: string): Proposal[] {
    return this.proposals.filter(
      (proposal) => proposal.conversationId === conversationId && proposal.status !== "pending",
    );
  }

  private requirePending(proposalId: string): Proposal {
    const proposal = this.get(proposalId);
    if (proposal.status !== "pending")
      throw new ConflictError(`Proposal ${proposalId} is already ${proposal.status}`);
    return proposal;
  }

  private resolve(proposal: Proposal, status: Proposal["status"], note: string): void {
    proposal.status = status;
    proposal.resolutionNote = note;
    proposal.resolvedAt = new Date().toISOString();
    this.changed(proposal.conversationId);
  }

  private changed(conversationId: string): void {
    this.persistence.scheduleSnapshot("proposals", () =>
      this.storage.proposals.save(this.proposals),
    );
    this.events.emit("proposals-changed", { conversationId });
  }
}
