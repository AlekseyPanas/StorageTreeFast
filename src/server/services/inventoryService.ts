import { randomUUID } from "node:crypto";
import type { ItemId } from "../../shared/domain/item.ts";
import type { ChangeSource, InventoryOperation } from "../../shared/domain/operations.ts";
import { inverseOperationOf } from "../domain/inverseOperation.ts";
import type { HistoryEntry } from "../../shared/domain/records.ts";
import type { ValidationIssue } from "../../shared/domain/validation.ts";
import { Inventory } from "../domain/inventory.ts";
import { ItemIdAllocator } from "../domain/itemIdAllocator.ts";
import { createdItemIdOf } from "../domain/operationReferences.ts";
import {
  type AppliedChange,
  OperationApplier,
  OperationError,
} from "../domain/operationApplier.ts";
import type { InventoryValidator } from "../domain/validation/inventoryValidator.ts";
import type { SearchOutcome, SearchService } from "../search/searchService.ts";
import type { StorageBackend } from "../storage/ports.ts";
import type { AppEvents } from "./appEvents.ts";
import type { PersistenceQueue } from "./persistenceQueue.ts";
import { NotFoundError } from "./serviceErrors.ts";

export type ExecutionResult =
  | { ok: true; changes: AppliedChange[]; version: number }
  | { ok: false; errors: ValidationIssue[]; message: string };

export interface InventoryServiceDependencies {
  storage: StorageBackend;
  validator: InventoryValidator;
  search: SearchService;
  persistence: PersistenceQueue;
  events: AppEvents;
  applier?: OperationApplier;
}

/**
 * The single gateway for reading and changing the inventory. Every change is
 * applied to a copy, validated, and only then committed, persisted and logged.
 */
export class InventoryService {
  private readonly dependencies: InventoryServiceDependencies;
  private readonly applier: OperationApplier;
  private readonly idAllocator = new ItemIdAllocator();
  private inventory = new Inventory([], [], []);
  private issues: ValidationIssue[] = [];
  private history: HistoryEntry[] = [];
  private version = 0;

  constructor(dependencies: InventoryServiceDependencies) {
    this.dependencies = dependencies;
    this.applier = dependencies.applier ?? new OperationApplier();
  }

  async load(): Promise<void> {
    const { storage } = this.dependencies;
    // Fields first: the items codec needs their types to decode custom columns.
    const fields = await storage.fields.load();
    const [storedItems, tags, sections, history] = await Promise.all([
      storage.items.load(),
      storage.tags.load(),
      storage.sections.load(),
      storage.history.load(),
    ]);
    // Items saved before sections existed have no list yet.
    const items = storedItems.map((item) => ({ ...item, sections: item.sections ?? [] }));
    this.history = history;
    this.idAllocator.observe(items.map((item) => item.id));
    this.replaceState(new Inventory(items, fields, tags, sections));
  }

  /** Ids for new items, never handed out twice; see ItemIdAllocator. */
  allocateItemIds(count: number): ItemId[] {
    return this.idAllocator.allocate(count);
  }

  observeItemIds(itemIds: Iterable<ItemId>): void {
    this.idAllocator.observe(itemIds);
  }

  current(): Inventory {
    return this.inventory;
  }

  currentVersion(): number {
    return this.version;
  }

  currentIssues(): ValidationIssue[] {
    return this.issues;
  }

  /** Validates operations against the current state without committing anything. */
  preview(
    operations: InventoryOperation[],
    base: Inventory = this.inventory,
  ): ExecutionResult & { candidate?: Inventory } {
    const candidate = base.clone();
    const changes: AppliedChange[] = [];
    try {
      for (const operation of operations) changes.push(this.applier.apply(candidate, operation));
    } catch (error) {
      if (error instanceof OperationError) return { ok: false, errors: [], message: error.message };
      throw error;
    }

    const baselineIssues =
      base === this.inventory ? this.issues : this.dependencies.validator.validate(base);
    const errors = this.dependencies.validator.newErrors(baselineIssues, candidate);
    if (errors.length > 0) {
      return { ok: false, errors, message: errors.map((error) => error.message).join("; ") };
    }
    return { ok: true, changes, version: this.version, candidate };
  }

  /** Applies operations atomically: either all are committed or none are. */
  async execute(operations: InventoryOperation[], source: ChangeSource): Promise<ExecutionResult> {
    const result = this.preview(operations);
    if (!result.ok || !result.candidate) return result;

    this.replaceState(result.candidate);
    this.observeItemIds(
      operations.map(createdItemIdOf).filter((itemId): itemId is ItemId => itemId !== null),
    );
    this.persist(result.changes, source);
    this.dependencies.events.emit("inventory-changed", { version: this.version });
    return { ok: true, changes: result.changes, version: this.version };
  }

  /** Newest first. */
  recentHistory(limit: number): HistoryEntry[] {
    return this.history.slice(-limit).reverse();
  }

  /** Reverts one history entry by applying its inverse, as a new change (so it can be undone too). */
  async undo(historyEntryId: string): Promise<ExecutionResult> {
    const entry = this.history.find((candidate) => candidate.id === historyEntryId);
    if (!entry) throw new NotFoundError(`History entry ${historyEntryId} not found`);

    const inverse = inverseOperationOf(entry);
    if (!inverse.ok) return { ok: false, errors: [], message: inverse.reason };
    return this.execute([inverse.operation], "user");
  }

  search(queryText: string): Promise<SearchOutcome> {
    const itemIdsWithIssues = new Set(
      this.issues
        .map((issue) => issue.itemId)
        .filter((itemId): itemId is ItemId => itemId !== null),
    );
    return this.dependencies.search.search(this.inventory, queryText, itemIdsWithIssues);
  }

  private replaceState(next: Inventory): void {
    this.inventory = next;
    this.issues = this.dependencies.validator.validate(next);
    this.version += 1;
    void this.dependencies.search.reindex(next.allItems());
  }

  private persist(changes: AppliedChange[], source: ChangeSource): void {
    const { storage, persistence } = this.dependencies;
    const touches = (predicate: (change: AppliedChange) => boolean) => changes.some(predicate);

    if (touches((change) => change.upsertedItemIds.length + change.deletedItemIds.length > 0)) {
      persistence.scheduleSnapshot("items", () => storage.items.save(this.inventory.allItems()));
    }
    if (touches((change) => change.upsertedFieldKeys.length + change.deletedFieldKeys.length > 0)) {
      persistence.scheduleSnapshot("fields", () => storage.fields.save(this.inventory.allFields()));
    }
    if (touches((change) => change.upsertedTagNames.length > 0)) {
      persistence.scheduleSnapshot("tags", () => storage.tags.save(this.inventory.allTags()));
    }
    if (touches((change) => change.sectionsChanged)) {
      persistence.scheduleSnapshot("sections", () =>
        storage.sections.save(this.inventory.allSections()),
      );
    }

    const timestamp = new Date().toISOString();
    const entries: HistoryEntry[] = changes.map((change) => ({
      id: randomUUID(),
      timestamp,
      source,
      operation: change.operation,
      before: change.before ? JSON.stringify(change.before) : "",
      summary: change.summary,
    }));
    this.history.push(...entries);
    void persistence.enqueueAppend(() => storage.history.append(entries));
  }
}
