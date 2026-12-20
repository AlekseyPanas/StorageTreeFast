import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canonicalizePlacement,
  formatPlacement,
  parsePlacement,
  placementLinks,
  PlacementSyntaxError,
  replaceReference,
} from "../src/shared/domain/placementSyntax.ts";

describe("placement syntax", () => {
  it("round-trips every form used in the original sheet", () => {
    const examples = [
      "376",
      "376, 678?",
      "670?, 107?",
      "[562, 778]+",
      "[670, 557]",
      "790+",
      "[(144?, 663?, 163?), 163]",
      "[472, 678?]+, 376",
    ];
    for (const example of examples) assert.equal(formatPlacement(parsePlacement(example)), example);
  });

  it("normalizes spacing", () => {
    assert.equal(canonicalizePlacement("144?,663?,  717?"), "144?, 663?, 717?");
  });

  it("treats empty text as no parents", () => {
    assert.deepEqual(parsePlacement("   "), []);
  });

  it("propagates uncertainty and spread to nested references", () => {
    const links = placementLinks(parsePlacement("[(144?, 663), 163], 5?"));
    assert.deepEqual(links, [
      { parentId: 144, uncertain: true, spread: true },
      { parentId: 663, uncertain: false, spread: true },
      { parentId: 163, uncertain: false, spread: true },
      { parentId: 5, uncertain: true, spread: false },
    ]);
  });

  it("reports the position of malformed input", () => {
    assert.throws(
      () => parsePlacement("261,  107]"),
      (error: unknown) => error instanceof PlacementSyntaxError && error.position === 9,
    );
    assert.throws(() => parsePlacement("[1, 2"), PlacementSyntaxError);
    assert.throws(() => parsePlacement("abc"), PlacementSyntaxError);
  });

  it("renders names with a labeler", () => {
    const names: Record<number, string> = { 376: "CA", 678: "CALI OUTLETS" };
    assert.equal(
      formatPlacement(parsePlacement("376, 678?"), (itemId) => names[itemId] as string),
      "CA, CALI OUTLETS?",
    );
  });

  it("replaces references deep inside unions", () => {
    const replaced = replaceReference(parsePlacement("[(1?, 2), 3]+"), 2, 9);
    assert.equal(formatPlacement(replaced), "[(1?, 9), 3]+");
  });
});
