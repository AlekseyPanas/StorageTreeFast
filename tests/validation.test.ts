import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Inventory } from "../src/server/domain/inventory.ts";
import { InventoryValidator } from "../src/server/domain/validation/inventoryValidator.ts";
import { makeItem, PACKED_FIELD, sampleItems } from "./support/testServices.ts";

const validator = new InventoryValidator();
const tags = [{ name: "Furniture: Bedding", description: "" }];

function issuesFor(items = sampleItems(), fields = [PACKED_FIELD]) {
  return validator.validate(new Inventory(items, fields, tags));
}

describe("inventory rules", () => {
  it("accepts the sample household", () => {
    assert.deepEqual(
      issuesFor().filter((issue) => issue.severity === "error"),
      [],
    );
  });

  it("rejects parents that do not exist", () => {
    const issues = issuesFor([
      ...sampleItems(),
      makeItem({ id: 9, name: "Ghost child", volume: "404" }),
    ]);
    assert.ok(issues.some((issue) => issue.ruleId === "parents-exist" && issue.itemId === 9));
  });

  it("rejects items without any parent", () => {
    const issues = issuesFor([...sampleItems(), makeItem({ id: 9, name: "Orphan", volume: "" })]);
    assert.ok(issues.some((issue) => issue.ruleId === "rooted" && issue.itemId === 9));
  });

  it("detects placement loops", () => {
    const items = sampleItems().map((item) => (item.id === 2 ? { ...item, volume: "3" } : item));
    assert.ok(issuesFor(items).some((issue) => issue.ruleId === "acyclic"));
  });

  it("warns when a part is somewhere its whole is not", () => {
    const items = sampleItems().map((item) => (item.id === 7 ? { ...item, volume: "5" } : item));
    const issue = issuesFor(items).find((candidate) => candidate.ruleId === "matter-part-location");
    assert.equal(issue?.severity, "warning");
    assert.equal(issue?.itemId, 7);
  });

  it("allows a part inside a place that is within its whole's location", () => {
    const items = sampleItems().map((item) => (item.id === 7 ? { ...item, volume: "2" } : item));
    assert.ok(!issuesFor(items).some((issue) => issue.ruleId === "matter-part-location"));
  });

  it("type-checks custom field values", () => {
    const items = [
      ...sampleItems(),
      makeItem({ id: 9, name: "Bag", volume: "2", fields: { packed: "yes" } }),
    ];
    assert.ok(
      issuesFor(items).some(
        (issue) => issue.ruleId === "known-fields" && issue.severity === "error",
      ),
    );
  });

  it("only reports errors a change introduces", () => {
    const broken = [...sampleItems(), makeItem({ id: 9, name: "Ghost child", volume: "404" })];
    const baseline = validator.validate(new Inventory(broken, [], tags));
    const candidate = new Inventory(
      [...broken, makeItem({ id: 10, name: "New", volume: "2" })],
      [],
      tags,
    );
    assert.deepEqual(validator.newErrors(baseline, candidate), []);
  });
});
