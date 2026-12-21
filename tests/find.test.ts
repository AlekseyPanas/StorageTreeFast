import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ItemView } from "../src/shared/api/contracts.ts";
import type { Item } from "../src/shared/domain/item.ts";
import {
  findNeedle,
  idsLeadingToMatches,
  matchesFind,
  splitByNeedle,
} from "../src/web/lib/find.ts";
import { arrangeEntries } from "../src/web/lib/grouping.ts";
import type { TreeModel } from "../src/web/lib/treeModel.ts";
import { makeItem } from "./support/testServices.ts";

function view(overrides: Partial<Item> & Pick<Item, "id" | "name">): ItemView {
  return { ...makeItem(overrides), parents: [], volumeLabel: "", matterLabel: "" };
}

const edge = (childId: number) => ({
  childId,
  via: [],
  uncertain: false,
  matter: false,
  spread: false,
});

describe("find", () => {
  it("matches literal text in the name or contents, ignoring case", () => {
    const needle = findNeedle("  CHARGer ");
    assert.ok(matchesFind(view({ id: 1, name: "Phone charger" }), needle));
    assert.ok(matchesFind(view({ id: 2, name: "Bag", contents: "chargers, cables" }), needle));
    assert.ok(!matchesFind(view({ id: 3, name: "Cable" }), needle));
    assert.ok(!matchesFind(view({ id: 4, name: "Cable" }), findNeedle("")));
  });

  it("splits text so every occurrence can be marked", () => {
    assert.deepEqual(splitByNeedle("Charger & charging cable", "charg"), [
      { text: "Charg", match: true },
      { text: "er & ", match: false },
      { text: "charg", match: true },
      { text: "ing cable", match: false },
    ]);
  });

  it("opens only the tree branches that lead to a match, even with a loop in the data", () => {
    const items = new Map(
      [
        view({ id: 0, name: "EVERYTHING" }),
        view({ id: 1, name: "Closet" }),
        view({ id: 2, name: "Box" }),
        view({ id: 3, name: "Charger" }),
        view({ id: 4, name: "Garage" }),
      ].map((item) => [item.id, item]),
    );
    const model: TreeModel = {
      rootIds: [0],
      childrenOf: new Map([
        [0, [edge(1), edge(4)]],
        [1, [edge(2)]],
        [2, [edge(3), edge(1)]], // a loop back to the closet
      ]),
    };
    assert.deepEqual(
      [...idsLeadingToMatches(model, items, "charger")].sort(),
      [0, 1, 2],
      "the garage stays closed",
    );
  });

  it("opens a collapsed group that holds a match", () => {
    const rows = [view({ id: 1, name: "Charger", tags: ["Tech"] }), view({ id: 2, name: "Hat" })];
    const outline = (revealed: (item: ItemView) => boolean) =>
      arrangeEntries(rows, ["tag"], { sections: [] }, new Set(["/tag:Tech"]), revealed).map(
        (entry) => (entry.type === "divider" ? entry.label : entry.item.id),
      );
    assert.deepEqual(
      outline(() => false),
      ["Tech", "No tag", 2],
    );
    assert.deepEqual(
      outline((item) => matchesFind(item, "charger")),
      ["Tech", 1, "No tag", 2],
    );
  });
});
