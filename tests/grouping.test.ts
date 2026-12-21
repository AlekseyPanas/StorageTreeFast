import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ItemView } from "../src/shared/api/contracts.ts";
import type { Item } from "../src/shared/domain/item.ts";
import {
  arrangeEntries,
  groupAt,
  type GroupingLevel,
  type ListEntry,
} from "../src/web/lib/grouping.ts";
import { makeItem } from "./support/testServices.ts";

const SECTIONS = [
  { name: "Tech", description: "" },
  { name: "Clothes", description: "" },
];

function view(overrides: Partial<Item> & Pick<Item, "id" | "name">): ItemView {
  return { ...makeItem(overrides), parents: [], volumeLabel: "", matterLabel: "" };
}

const ROWS = [
  view({ id: 1, name: "Jacket", sections: ["Clothes"], tags: ["Clothes: Jacket"] }),
  view({ id: 2, name: "All cables", kind: "category", sections: ["Tech"], tags: ["Tech"] }),
  view({ id: 3, name: "Charger", sections: ["Tech", "Clothes"], tags: ["Tech", "Travel"] }),
  view({ id: 4, name: "Loose thing" }),
];

/** "|label" for a divider (indented by depth), the item id for an item. */
function outline(levels: GroupingLevel[], collapsed: string[] = []): (string | number)[] {
  return arrangeEntries(ROWS, levels, { sections: SECTIONS }, new Set(collapsed)).map(
    (entry: ListEntry) =>
      entry.type === "divider" ? `${"  ".repeat(entry.depth)}|${entry.label}` : entry.item.id,
  );
}

describe("arranging items into groups", () => {
  it("lists rows as they are with no grouping", () => {
    assert.deepEqual(outline([]), [1, 2, 3, 4]);
  });

  it("groups by section in section order, repeating items in several sections", () => {
    assert.deepEqual(outline(["section"]), ["|Tech", 2, 3, "|Clothes", 1, 3, "|No section", 4]);
  });

  it("puts categories first when grouping by type", () => {
    assert.deepEqual(outline(["type"]), ["|Categories", 2, "|Items and places", 1, 3, 4]);
  });

  it("groups by full tag, so sub tags are their own groups, with untagged items last", () => {
    assert.deepEqual(outline(["tag"]), [
      "|Clothes: Jacket",
      1,
      "|Tech",
      2,
      3,
      "|Travel",
      3,
      "|No tag",
      4,
    ]);
  });

  it("nests levels in the chosen order", () => {
    assert.deepEqual(outline(["type", "tag"]), [
      "|Categories",
      "  |Tech",
      2,
      "|Items and places",
      "  |Clothes: Jacket",
      1,
      "  |Tech",
      3,
      "  |Travel",
      3,
      "  |No tag",
      4,
    ]);
    assert.deepEqual(outline(["tag", "type"]).slice(0, 8), [
      "|Clothes: Jacket",
      "  |Items and places",
      1,
      "|Tech",
      "  |Categories",
      2,
      "  |Items and places",
      3,
    ]);
  });

  it("shows only the bar of a collapsed group", () => {
    assert.deepEqual(outline(["section", "type"], ["/section:Tech"]).slice(0, 3), [
      "|Tech",
      "|Clothes",
      "  |Items and places",
    ]);
  });

  it("prefills a new item with every group it is added under", () => {
    const entries = arrangeEntries(ROWS, ["section", "type"], { sections: SECTIONS }, new Set());
    const categoriesInTech = entries.find(
      (entry) => entry.type === "divider" && entry.path === "/section:Tech/type:category",
    );
    assert.ok(categoriesInTech?.type === "divider");
    assert.deepEqual(categoriesInTech.draft, { sections: ["Tech"], tags: [], kind: "category" });
  });
  it("reads the group a row sits in from its path, tag names with colons included", () => {
    assert.equal(groupAt("/section:Tech/tag:Body: Teeth", "tag"), "Body: Teeth");
    assert.equal(groupAt("/section:Tech/tag:Body: Teeth", "section"), "Tech");
    assert.equal(groupAt("/type:category", "tag"), null);
  });
});
