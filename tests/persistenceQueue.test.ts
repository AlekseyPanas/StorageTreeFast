import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type PersistenceStatus,
  PersistenceQueue,
} from "../src/server/services/persistenceQueue.ts";

describe("persistence queue", () => {
  it("reports when saving starts and when it finishes, without being asked", async () => {
    const reports: PersistenceStatus[] = [];
    const queue = new PersistenceQueue(5, (status) => reports.push(status));

    queue.scheduleSnapshot("items", async () => {});
    assert.equal(reports.at(-1)?.pendingWrites, 1, "saving reported right away");

    await queue.flush();
    const last = reports.at(-1);
    assert.equal(last?.pendingWrites, 0, "saved reported once the write finished");
    assert.ok(last?.lastSavedAt);
  });

  it("reports a failed save, then the successful retry", async () => {
    const reports: PersistenceStatus[] = [];
    const queue = new PersistenceQueue(5, (status) => reports.push(status));
    let attempts = 0;
    queue.scheduleSnapshot("items", async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("offline");
    });
    await queue.flush();
    assert.equal(reports.at(-1)?.lastError, "offline");

    await queue.flush(); // the retry; also clears the pending retry timer
    assert.equal(reports.at(-1)?.lastError, null);
    assert.equal(reports.at(-1)?.pendingWrites, 0);
  });
});
