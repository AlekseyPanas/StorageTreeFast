/**
 * Serializes writes to storage and coalesces repeated snapshot saves, so a burst
 * of edits becomes one write per table. Snapshot writers always read the latest
 * in-memory state when they run, so dropping intermediate saves loses nothing.
 */
export interface PersistenceStatus {
  pendingWrites: number;
  lastError: string | null;
  lastSavedAt: string | null;
}

const RETRY_DELAY_MILLISECONDS = 10_000;

export class PersistenceQueue {
  private readonly debounceMilliseconds: number;
  private readonly scheduledSnapshots = new Map<string, () => Promise<void>>();
  private flushTimer: NodeJS.Timeout | null = null;
  private chain: Promise<void> = Promise.resolve();
  private pendingAppends = 0;
  /** Appends that failed, retried in order on the next flush so no history or chat row is lost. */
  private failedAppends: (() => Promise<void>)[] = [];
  private status: PersistenceStatus = { pendingWrites: 0, lastError: null, lastSavedAt: null };
  private readonly onStatusChange: (status: PersistenceStatus) => void;
  private lastReportedStatus = JSON.stringify(this.status);

  /** `onStatusChange` hears every change, e.g. to tell browsers that saving finished. */
  constructor(
    debounceMilliseconds = 700,
    onStatusChange: (status: PersistenceStatus) => void = () => {},
  ) {
    this.debounceMilliseconds = debounceMilliseconds;
    this.onStatusChange = onStatusChange;
  }

  /** Schedules a whole-table save; later calls for the same table replace earlier ones. */
  scheduleSnapshot(tableName: string, write: () => Promise<void>): void {
    this.scheduledSnapshots.set(tableName, write);
    this.refreshPendingCount();
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => void this.flush(), this.debounceMilliseconds);
  }

  /** Queues an append immediately; appends are never coalesced. */
  async enqueueAppend(write: () => Promise<void>): Promise<void> {
    this.pendingAppends += 1;
    this.refreshPendingCount();
    const succeeded = await this.runInOrder(write);
    this.pendingAppends -= 1;
    if (!succeeded) this.scheduleAppendRetry(write);
    this.refreshPendingCount();
  }

  /** True when everything in memory has reached storage. */
  isSettled(): boolean {
    return this.status.pendingWrites === 0 && this.status.lastError === null;
  }

  private scheduleAppendRetry(write: () => Promise<void>): void {
    this.failedAppends.push(write);
    if (!this.flushTimer)
      this.flushTimer = setTimeout(() => void this.flush(), RETRY_DELAY_MILLISECONDS);
  }

  /** Writes everything scheduled so far and waits for it. */
  async flush(): Promise<void> {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;

    const retries = this.failedAppends;
    this.failedAppends = [];
    for (const write of retries) {
      if (!(await this.runInOrder(write))) this.scheduleAppendRetry(write);
    }

    const writes = [...this.scheduledSnapshots.entries()];
    this.scheduledSnapshots.clear();
    for (const [tableName, write] of writes) {
      const succeeded = await this.runInOrder(write);
      // A failed snapshot is retried later unless a newer save was scheduled meanwhile.
      if (!succeeded && !this.scheduledSnapshots.has(tableName)) {
        this.scheduledSnapshots.set(tableName, write);
        this.flushTimer = setTimeout(() => void this.flush(), RETRY_DELAY_MILLISECONDS);
      }
    }
    await this.chain;
    this.refreshPendingCount();
  }

  getStatus(): PersistenceStatus {
    return { ...this.status };
  }

  /** Runs a write after all earlier ones; resolves to whether it succeeded. Never rejects. */
  private runInOrder(write: () => Promise<void>): Promise<boolean> {
    const run = this.chain.then(async () => {
      try {
        await write();
        this.status.lastError = null;
        this.status.lastSavedAt = new Date().toISOString();
        return true;
      } catch (error) {
        this.status.lastError = error instanceof Error ? error.message : String(error);
        console.error(`Saving to storage failed: ${this.status.lastError}`);
        return false;
      } finally {
        this.reportStatus();
      }
    });
    this.chain = run.then(() => undefined);
    return run;
  }

  private refreshPendingCount(): void {
    this.status.pendingWrites =
      this.scheduledSnapshots.size + this.pendingAppends + this.failedAppends.length;
    this.reportStatus();
  }

  private reportStatus(): void {
    const current = JSON.stringify(this.status);
    if (current === this.lastReportedStatus) return;
    this.lastReportedStatus = current;
    this.onStatusChange(this.getStatus());
  }
}
