import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Item } from "../src/shared/domain/item.ts";
import { migrateLegacyRows } from "../src/server/migration/legacySheetMigrator.ts";
import {
  CellReader,
  ItemRowCodec,
  sectionCodec,
} from "../src/server/storage/google/sheetCodecs.ts";
import { createTestHarness, makeItem, sampleItems } from "./support/testServices.ts";

const SECTIONS = [
  { name: "Tech", description: "" },
  { name: "Clothes", description: "" },
];

async function harnessWithSections() {
  const items = sampleItems().map((item) =>
    item.id === 4 ? { ...item, sections: ["Tech", "Clothes"] } : item,
  );
  const harness = await createTestHarness({ items });
  await harness.storage.sections.save(SECTIONS);
  await harness.services.reloadFromStorage();
  return harness;
}

describe("sections", () => {
  it("creates, moves, renames and deletes sections, updating items", async () => {
    const { services, storage, close } = await harnessWithSections();
    const execute = (operations: Parameters<typeof services.inventory.execute>[0]) =>
      services.inventory.execute(operations, "user");
    const sectionNames = () =>
      services.inventory
        .current()
        .allSections()
        .map((section) => section.name);
    const sectionsOfItem = () => services.inventory.current().getItem(4)?.sections;

    assert.equal(
      (await execute([{ type: "create_section", section: { name: "Body", description: "" } }])).ok,
      true,
    );
    assert.deepEqual(sectionNames(), ["Tech", "Clothes", "Body"]);

    await execute([{ type: "update_section", name: "Body", changes: {}, position: 0 }]);
    assert.deepEqual(sectionNames(), ["Body", "Tech", "Clothes"]);

    await execute([{ type: "update_section", name: "Tech", changes: { name: "Electronics" } }]);
    assert.deepEqual(sectionNames(), ["Body", "Electronics", "Clothes"]);
    assert.deepEqual(sectionsOfItem(), ["Electronics", "Clothes"], "rename reaches items");

    await execute([{ type: "delete_section", name: "Clothes" }]);
    assert.deepEqual(sectionsOfItem(), ["Electronics"], "delete takes it off items");
    assert.ok(services.inventory.current().getItem(4), "the item itself stays");

    await services.persistence.flush();
    assert.deepEqual(
      (await storage.sections.load()).map((section) => section.name),
      ["Body", "Electronics"],
    );
    assert.deepEqual((await storage.items.load()).find((item) => item.id === 4)?.sections, [
      "Electronics",
    ]);
    await close();
  });

  it("refuses an item listed under a section that does not exist", async () => {
    const { services, close } = await harnessWithSections();
    const result = await services.inventory.execute(
      [{ type: "update_item", itemId: 2, changes: { sections: ["Tehc"] } }],
      "user",
    );
    assert.equal(result.ok, false);
    await close();
  });

  it("refuses a duplicate section name", async () => {
    const { services, close } = await harnessWithSections();
    const result = await services.inventory.execute(
      [{ type: "update_section", name: "Tech", changes: { name: "Clothes" } }],
      "user",
    );
    assert.equal(result.ok, false);
    await close();
  });

  it("loads items stored before sections existed", async () => {
    const legacyItem = { ...makeItem({ id: 1, name: "Old" }) } as Partial<Item>;
    delete legacyItem.sections;
    const { services, close } = await createTestHarness({
      items: [makeItem({ id: 0, name: "EVERYTHING", kind: "place" }), legacyItem as Item],
    });
    assert.deepEqual(services.inventory.current().getItem(1)?.sections, []);
    await close();
  });

  it("filters with section: and has:section, and matches section names as words", async () => {
    const { services, close } = await harnessWithSections();
    const ids = async (query: string) =>
      (await services.inventory.search(query)).hits.map((hit) => hit.itemId);
    assert.deepEqual(await ids("section:tech"), [4]);
    assert.deepEqual(await ids("section:nothing|clo"), [4]);
    assert.ok(!(await ids("-has:section")).includes(4));
    assert.ok((await ids("tech")).includes(4), "a plain word matches the section name");
    await close();
  });

  it("round-trips sections through the sheet codecs", () => {
    const codec = new ItemRowCodec(() => []);
    const items = [makeItem({ id: 1, name: "Bag", sections: ["Tech", "Career, Financial, Life"] })];
    const headers = codec.headers(items);
    const [row] = codec.toRows(items);
    assert.deepEqual(
      codec.fromRow(new CellReader(headers, row ?? []))?.sections,
      items[0]?.sections,
    );

    const sectionHeaders = sectionCodec.headers();
    const decoded = sectionCodec
      .toRows(SECTIONS)
      .map((sectionRow) => sectionCodec.fromRow(new CellReader(sectionHeaders, sectionRow)));
    assert.deepEqual(decoded, SECTIONS);
  });

  it("migrates the sheet's divider rows into sections", () => {
    const row = (tags: string, id: string, name: string) => [tags, id, "", "", "", "", name, "0"];
    const sheet = [
      ["o"],
      ["Tags", "ID"],
      row("", "0", "EVERYTHING"),
      row("Tech", "", ""),
      row("", "10", "Charger"),
      row("", "", ""), // light spacer inside a section: the section continues
      row("", "11", "Cable"),
      row("Tech", "", ""), // repeated divider: same section
      row("", "12", "Mouse"),
      row("", "", ""), // black divider before the digital places: the section ends
      row("", "2", "DIGITAL"),
      row("", "13", "Notes App"),
      row("Data", "", ""),
      row("", "14", "Spreadsheet"),
    ];
    const result = migrateLegacyRows(sheet, [], "now");
    const sectionsOf = (itemId: number) =>
      result.items.find((item) => item.id === itemId)?.sections;

    assert.deepEqual(
      result.sections.map((section) => section.name),
      ["Tech", "Data"],
    );
    assert.deepEqual(sectionsOf(0), []);
    assert.deepEqual(sectionsOf(10), ["Tech"]);
    assert.deepEqual(sectionsOf(11), ["Tech"]);
    assert.deepEqual(sectionsOf(12), ["Tech"]);
    assert.deepEqual(sectionsOf(2), []);
    assert.deepEqual(sectionsOf(13), []);
    assert.deepEqual(sectionsOf(14), ["Data"]);
  });
});
