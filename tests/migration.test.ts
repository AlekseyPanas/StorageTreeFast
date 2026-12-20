import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseCsv } from "../src/server/migration/csv.ts";
import {
  classifyKind,
  migrateLegacyRows,
  parseLegacyTags,
  splitLegacyName,
  splitLegacyParents,
} from "../src/server/migration/legacySheetMigrator.ts";

describe("legacy sheet migration", () => {
  it("splits 'probably with' contents and ;; notes out of names", () => {
    assert.deepEqual(
      splitLegacyName("Paperwork Physical Folder (Yellow) pw/ important paperwork, RC"),
      {
        name: "Paperwork Physical Folder (Yellow)",
        contents: "important paperwork, RC",
        notes: "",
      },
    );
    assert.deepEqual(splitLegacyName("All Knowledge;; EEL: ( Distilled pure knowledge )"), {
      name: "All Knowledge",
      contents: "",
      notes: "EEL: ( Distilled pure knowledge )",
    });
  });

  it("moves <id> matter references out and repairs a missing bracket", () => {
    const report: string[] = [];
    assert.deepEqual(splitLegacyParents("<196>", "Intel CPU", report), {
      volume: "",
      matter: "196",
    });
    assert.deepEqual(splitLegacyParents("261,  107]", "Memories", report), {
      volume: "[261, 107]",
      matter: "",
    });
    assert.equal(report.length, 1);
  });

  it("parses comma tags, grouped sub tags and missing spaces", () => {
    assert.deepEqual(parseLegacyTags("Paragliding, Tech: Mobile"), ["Paragliding", "Tech: Mobile"]);
    assert.deepEqual(parseLegacyTags("Transportation: (Motorcycle, Boxes Manuals Parts)"), [
      "Transportation: Motorcycle",
      "Transportation: Boxes Manuals Parts",
    ]);
    assert.deepEqual(parseLegacyTags("Tech: Wires, Cables, Chargers"), [
      "Tech: Wires, Cables, Chargers",
    ]);
    assert.deepEqual(parseLegacyTags("Tools & Repair:Safety Gear Clothes"), [
      "Tools & Repair: Safety Gear Clothes",
    ]);
  });

  it("classifies places, categories and items", () => {
    assert.equal(classifyKind(778, "CALI CLOSET"), "place");
    assert.equal(classifyKind(563, "All Except Explicit Entries: Backpacks"), "category");
    assert.equal(classifyKind(798, "All EEL files deemed Temporary"), "category");
    assert.equal(classifyKind(31, "Black Backpack Coarse"), "item");
  });

  it("gives duplicate ids fresh ids and keeps checkbox values", () => {
    const csv = [
      "o,3,CHK1,CHK2,,Notes,,,,,",
      "Tags,ID,Prep1,Prep2,Prep4,Prep5,Location Name,PLID(s),,Photo or URL,",
      ",0,FALSE,FALSE,FALSE,,EVERYTHING,,,,",
      'Body,1,TRUE,FALSE,FALSE,,"Soap, Lavender",0,,,CHG',
      ",1,FALSE,FALSE,FALSE,,Second One,0,,,",
    ].join("\n");
    const result = migrateLegacyRows(parseCsv(csv), [], "2026-01-01T00:00:00.000Z");
    assert.deepEqual(
      result.items.map((item) => item.id),
      [0, 1, 2],
    );
    assert.equal(result.items[1]?.name, "Soap, Lavender");
    assert.equal(result.items[1]?.fields.prep1, true);
    assert.equal(result.items[1]?.fields.chg, true);
    assert.match(result.report[0] as string, /Duplicate id 1/);
  });
});
