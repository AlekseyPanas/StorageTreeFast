import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CellReader,
  ItemRowCodec,
  messageCodec,
} from "../src/server/storage/google/sheetCodecs.ts";
import type { ChatMessage } from "../src/shared/domain/records.ts";
import { makeItem, PACKED_FIELD } from "./support/testServices.ts";

function roundTrip<RecordType>(
  codec: {
    headers(records: RecordType[]): string[];
    toRows(records: RecordType[]): unknown[][];
    fromRow(row: CellReader): RecordType | null;
  },
  records: RecordType[],
) {
  const headers = codec.headers(records);
  return codec.toRows(records).map((row) => codec.fromRow(new CellReader(headers, row)));
}

describe("sheet row codecs", () => {
  it("round-trips items, including custom columns and a readable location", () => {
    const codec = new ItemRowCodec(() => [PACKED_FIELD]);
    const items = [
      makeItem({ id: 0, name: "EVERYTHING", kind: "place", fields: { packed: false } }),
      makeItem({
        id: 1,
        name: "Bag",
        tags: ["Tech: Wires, Cables, Chargers", "Travel"],
        volume: "0?",
        fields: { packed: true },
      }),
    ];
    const rows = codec.toRows(items);
    assert.equal(rows[1]?.[3], "EVERYTHING?", "location column shows names");
    assert.deepEqual(roundTrip(codec, items), items);
  });

  it("spreads long JSON over several cells and joins it back", () => {
    const longText = "x".repeat(60_000);
    const message: ChatMessage = {
      id: "m1",
      conversationId: "c1",
      sequence: 0,
      role: "assistant",
      blocks: [{ type: "text", text: longText }],
      providerPayload: { content: [{ type: "thinking", thinking: "", signature: "abc" }] },
      visible: true,
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const [decoded] = roundTrip(messageCodec, [message]);
    assert.deepEqual(decoded, message);
    assert.ok(messageCodec.toRows([message])[0]?.every((cell) => String(cell).length <= 50_000));
  });
});
