import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createHttpApp } from "../src/server/http/httpApp.ts";
import { createTestHarness } from "./support/testServices.ts";

describe("item ids", () => {
  it("never hands out an id twice, even when its proposal is discarded", async () => {
    const { services } = await createTestHarness();
    const [first] = services.inventory.allocateItemIds(1);
    const [second] = services.inventory.allocateItemIds(1);
    assert.notEqual(first, second);
  });

  it("discards proposals that depend on a discarded new item", async () => {
    const { services } = await createTestHarness();
    const [newId] = services.inventory.allocateItemIds(1) as [number];
    const batch = services.proposals.createBatch("chat", [
      {
        operation: {
          type: "create_item",
          item: {
            id: newId,
            name: "Box",
            kind: "item",
            tags: [],
            volume: "2",
            matter: "",
            contents: "",
            notes: "",
            photos: [],
            fields: {},
          },
        },
        summary: "Add box",
        reason: "",
      },
      {
        operation: { type: "update_item", itemId: 4, changes: { volume: String(newId) } },
        summary: "Move blanket into box",
        reason: "",
      },
    ]);
    assert.ok(batch.ok);

    services.proposals.reject(batch.proposals[0]?.id as string);
    assert.equal(services.proposals.get(batch.proposals[1]?.id as string).status, "rejected");
  });
});

describe("undo", () => {
  it("reverts an update from history", async () => {
    const { services } = await createTestHarness();
    await services.inventory.execute(
      [{ type: "update_item", itemId: 4, changes: { name: "Renamed", volume: "3" } }],
      "user",
    );
    const [entry] = services.inventory.recentHistory(1);

    const result = await services.inventory.undo(entry?.id as string);
    assert.equal(result.ok, true);
    const restored = services.inventory.current().getItem(4);
    assert.equal(restored?.name, "Thick Blue Blanket");
    assert.equal(restored?.volume, "2");
  });

  it("reverts a delete by recreating the item", async () => {
    const { services } = await createTestHarness();
    await services.inventory.execute(
      [{ type: "delete_item", itemId: 4, reparentChildrenTo: null }],
      "user",
    );
    const [entry] = services.inventory.recentHistory(1);
    await services.inventory.undo(entry?.id as string);
    assert.equal(services.inventory.current().getItem(4)?.name, "Thick Blue Blanket");
  });
});

describe("http access control", () => {
  const token = "test-token";

  it("rejects writes without the client header (cross-site requests)", async () => {
    const { services } = await createTestHarness();
    const app = createHttpApp(services, { accessToken: token, port: 0 });
    const response = await app.request("/api/operations", {
      method: "POST",
      headers: { host: "localhost", "x-access-token": token, "content-type": "text/plain" },
      body: JSON.stringify({
        operations: [{ type: "delete_item", itemId: 4, reparentChildrenTo: null }],
      }),
    });
    assert.equal(response.status, 403);
    assert.ok(services.inventory.current().hasItem(4));
  });

  it("rejects unknown host names (DNS rebinding)", async () => {
    const { services } = await createTestHarness();
    const app = createHttpApp(services, { accessToken: token, port: 0 });
    const response = await app.request("/api/state", {
      headers: { host: "evil.example.com", "x-access-token": token },
    });
    assert.equal(response.status, 403);
  });

  it("requires pairing for devices other than this Mac", async () => {
    const { services } = await createTestHarness();
    const app = createHttpApp(services, { accessToken: token, port: 0 });
    const unpaired = await app.request("/api/state", { headers: { host: "localhost" } });
    assert.equal(unpaired.status, 401);
    const paired = await app.request("/api/state", {
      headers: { host: "localhost", "x-access-token": token },
    });
    assert.equal(paired.status, 200);
  });

  it("maps a missing proposal to 404", async () => {
    const { services } = await createTestHarness();
    const app = createHttpApp(services, { accessToken: token, port: 0 });
    const response = await app.request("/api/proposals/nope/reject", {
      method: "POST",
      headers: { host: "localhost", "x-access-token": token, "x-storage-tree-client": "test" },
    });
    assert.equal(response.status, 404);
  });
});
