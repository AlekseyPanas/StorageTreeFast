import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ItemView, ParentLinkView } from "../src/shared/api/contracts.ts";
import { buildTreeModel } from "../src/web/lib/treeModel.ts";
import { makeItem } from "./support/testServices.ts";

function view(id: number, name: string, parents: Partial<ParentLinkView>[] = []): ItemView {
  return {
    ...makeItem({ id, name }),
    path: [],
    volumeLabel: "",
    matterLabel: "",
    parents: parents.map((link) => ({
      parentId: 0,
      relation: "volume",
      uncertain: false,
      spread: false,
      ...link,
    })),
  };
}

// C contains B contains A; D is in C, maybe.
const items = [
  view(0, "EVERYTHING"),
  view(10, "C", [{ parentId: 0 }]),
  view(11, "B", [{ parentId: 10 }]),
  view(12, "A", [{ parentId: 11 }]),
  view(13, "D", [{ parentId: 10, uncertain: true }]),
];

describe("tree model", () => {
  it("connects visible items through hidden ones and reports what was skipped", () => {
    const model = buildTreeModel(items, new Set([10, 12]));
    assert.deepEqual(model.rootIds, [10]);
    assert.deepEqual(model.childrenOf.get(10), [
      { childId: 12, via: [11], uncertain: false, matter: false, spread: false },
    ]);
  });

  it("shows the full hierarchy without a filter", () => {
    const model = buildTreeModel(items, null);
    assert.deepEqual(model.rootIds, [0]);
    assert.deepEqual(
      model.childrenOf.get(10)?.map((edge) => edge.childId),
      [11, 13],
    );
    assert.equal(model.childrenOf.get(10)?.[1]?.uncertain, true);
  });

  it("makes matches with no visible ancestor into roots", () => {
    const model = buildTreeModel(items, new Set([12, 13]));
    assert.deepEqual(model.rootIds.sort(), [12, 13]);
  });

  it("survives loops in bad data", () => {
    const looped = [view(1, "X", [{ parentId: 2 }]), view(2, "Y", [{ parentId: 1 }])];
    const model = buildTreeModel(looped, new Set([1]));
    assert.deepEqual(model.rootIds, [1]);
  });
});
