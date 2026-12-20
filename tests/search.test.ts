import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_TUNING,
  fuseRankings,
  selectSemanticHits,
} from "../src/server/search/hybridSearch.ts";
import { LexicalIndex } from "../src/server/search/lexicalIndex.ts";
import { parseSearchQuery } from "../src/server/search/searchQuery.ts";
import { makeItem } from "./support/testServices.ts";

describe("search query language", () => {
  it("separates free text from qualifiers", () => {
    const query = parseSearchQuery('blue in:"cali closet" packed=true -tag:body #12 kind:item');
    assert.equal(query.freeText, "blue");
    assert.deepEqual(query.filters, [
      {
        type: "ancestor",
        text: "cali closet",
        itemId: null,
        includePossible: false,
        negated: false,
      },
      { type: "field", key: "packed", value: "true", negated: false },
      { type: "tag", text: "body", negated: true },
      { type: "id", itemId: 12, negated: false },
      { type: "kind", text: "item", negated: false },
    ]);
  });

  it("treats != as a negated field filter and in:#id as an id", () => {
    const query = parseSearchQuery("packed!=true in:#376");
    assert.deepEqual(query.filters[0], {
      type: "field",
      key: "packed",
      value: "true",
      negated: true,
    });
    assert.deepEqual(query.filters[1], {
      type: "ancestor",
      text: "#376",
      itemId: 376,
      includePossible: false,
      negated: false,
    });
  });

  it("supports in?: for possible locations", () => {
    assert.equal(
      (parseSearchQuery("in?:closet").filters[0] as { includePossible: boolean }).includePossible,
      true,
    );
  });

  it("keeps unknown qualifiers as text", () => {
    assert.equal(parseSearchQuery("note: hello").freeText, "note: hello");
  });
});

describe("keyword index", () => {
  const index = new LexicalIndex();
  index.rebuild([
    makeItem({ id: 1, name: "Large Red Black Box" }),
    makeItem({ id: 2, name: "Red Cloth Art Boxes" }),
    makeItem({ id: 3, name: "Main Electric Toothbrush" }),
    makeItem({ id: 4, name: "Blue Pencil Case", contents: "red pens" }),
  ]);

  it("requires every word and ranks names above contents", () => {
    const hits = index.search("red box").map((hit) => hit.itemId);
    assert.deepEqual(hits.slice(0, 2).sort(), [1, 2]);
    assert.ok(!hits.includes(4));
  });

  it("matches prefixes while typing and tolerates a typo", () => {
    assert.deepEqual(
      index.search("toothb").map((hit) => hit.itemId),
      [3],
    );
    assert.deepEqual(
      index.search("toothbrsh").map((hit) => hit.itemId),
      [3],
    );
  });

  it("does not treat a real word as a typo of another", () => {
    const books = new LexicalIndex();
    books.rebuild([
      makeItem({ id: 1, name: "Maps Book" }),
      makeItem({ id: 2, name: "Hiking Boots" }),
    ]);
    assert.deepEqual(
      books.search("boots").map((hit) => hit.itemId),
      [2],
    );
    assert.deepEqual(
      books.search("boot").map((hit) => hit.itemId),
      [2],
    );
  });
});

describe("rank fusion", () => {
  it("puts items found by both signals first", () => {
    const fused = fuseRankings(
      [
        { itemId: 1, score: 10 },
        { itemId: 2, score: 5 },
      ],
      [
        { itemId: 2, similarity: 0.9 },
        { itemId: 3, similarity: 0.85 },
      ],
    );
    assert.equal(fused[0]?.itemId, 2);
    assert.deepEqual(fused[0]?.matchedBy, ["keyword", "meaning"]);
  });

  it("drops weak semantic matches", () => {
    const kept = selectSemanticHits(
      [
        { itemId: 1, similarity: 0.8 },
        { itemId: 2, similarity: 0.7 },
        { itemId: 3, similarity: 0.5 },
      ],
      DEFAULT_TUNING,
    );
    assert.deepEqual(
      kept.map((hit) => hit.itemId),
      [1, 2],
    );
  });
});
