import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createTestHarness } from "./support/testServices.ts";

describe("inventory service", () => {
  it("moves an item and persists it", async () => {
    const { services, storage } = await createTestHarness();
    const result = await services.inventory.execute(
      [{ type: "update_item", itemId: 4, changes: { volume: "3" } }],
      "user",
    );
    assert.equal(result.ok, true);

    await services.persistence.flush();
    const stored = (await storage.items.load()).find((item) => item.id === 4);
    assert.equal(stored?.volume, "3");
    assert.equal((await storage.history.load()).length, 1);
  });

  it("refuses a change that breaks a rule and keeps the old state", async () => {
    const { services } = await createTestHarness();
    const result = await services.inventory.execute(
      [{ type: "update_item", itemId: 1, changes: { volume: "2" } }],
      "user",
    );
    assert.equal(result.ok, false);
    assert.equal(services.inventory.current().getItem(1)?.volume, "0");
  });

  it("applies a batch atomically", async () => {
    const { services } = await createTestHarness();
    const result = await services.inventory.execute(
      [
        { type: "update_item", itemId: 4, changes: { name: "Renamed" } },
        { type: "update_item", itemId: 4, changes: { volume: "999" } },
      ],
      "user",
    );
    assert.equal(result.ok, false);
    assert.equal(services.inventory.current().getItem(4)?.name, "Thick Blue Blanket");
  });

  it("requires a new home for things inside a deleted item, then re-points them", async () => {
    const { services } = await createTestHarness();
    const refused = await services.inventory.execute(
      [{ type: "delete_item", itemId: 2, reparentChildrenTo: null }],
      "user",
    );
    assert.equal(refused.ok, false);

    const accepted = await services.inventory.execute(
      [{ type: "delete_item", itemId: 2, reparentChildrenTo: 1 }],
      "user",
    );
    assert.equal(accepted.ok, true);
    assert.equal(services.inventory.current().getItem(3)?.volume, "1");
  });

  it("fills a new column with its default on every item, and removes it again", async () => {
    const { services } = await createTestHarness();
    await services.inventory.execute(
      [
        {
          type: "create_field",
          key: "packed",
          label: "Packed",
          fieldType: "boolean",
          defaultValue: false,
        },
      ],
      "user",
    );
    assert.ok(
      services.inventory
        .current()
        .allItems()
        .every((item) => item.fields.packed === false),
    );

    await services.inventory.execute([{ type: "delete_field", key: "packed" }], "user");
    assert.ok(
      services.inventory
        .current()
        .allItems()
        .every((item) => !("packed" in item.fields)),
    );
  });

  it("searches by column value and ancestor", async () => {
    const { services } = await createTestHarness();
    await services.inventory.execute(
      [
        {
          type: "create_field",
          key: "packed",
          label: "Packed",
          fieldType: "boolean",
          defaultValue: false,
        },
        { type: "update_item", itemId: 4, changes: { fields: { packed: true } } },
      ],
      "user",
    );
    const packed = await services.inventory.search("packed=true");
    assert.deepEqual(
      packed.hits.map((hit) => hit.itemId),
      [4],
    );

    const inCloset = await services.inventory.search("in:closet");
    assert.deepEqual(inCloset.hits.map((hit) => hit.itemId).sort(), [3, 4]);

    await services.inventory.execute(
      [{ type: "update_item", itemId: 6, changes: { volume: "1, 2?" } }],
      "user",
    );
    const definite = await services.inventory.search("in:closet");
    const possible = await services.inventory.search("in?:closet");
    assert.ok(!definite.hits.some((hit) => hit.itemId === 6));
    assert.ok(possible.hits.some((hit) => hit.itemId === 6));

    const either = await services.inventory.search("tag:furniture|nothing");
    assert.deepEqual(
      either.hits.map((hit) => hit.itemId),
      [4],
    );
  });
});
