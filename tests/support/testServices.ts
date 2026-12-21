import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { ClaudeCodeEngine } from "../../src/server/adapters/claudeCode/claudeCodeEngine.ts";
import { SubscriptionAuthGuard } from "../../src/server/adapters/claudeCode/subscriptionAuthGuard.ts";
import { CLIENT_HEADER } from "../../src/server/http/accessControl.ts";
import { createHttpApp } from "../../src/server/http/httpApp.ts";
import { type AppServices, createAppServices } from "../../src/server/appServices.ts";
import type { EmbeddingModel } from "../../src/server/search/embeddingModel.ts";
import { JsonFileStorage } from "../../src/server/storage/json/jsonFileStorage.ts";
import type { FieldDefinition, Item } from "../../src/shared/domain/item.ts";

/** Builds an item with sensible defaults so tests only state what matters. */
export function makeItem(overrides: Partial<Item> & Pick<Item, "id" | "name">): Item {
  return {
    kind: "item",
    tags: [],
    sections: [],
    volume: overrides.id === 0 ? "" : "0",
    matter: "",
    contents: "",
    notes: "",
    photos: [],
    fields: {},
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

/** A small household used across tests. */
export function sampleItems(): Item[] {
  return [
    makeItem({ id: 0, name: "EVERYTHING", kind: "place" }),
    makeItem({ id: 1, name: "CA", kind: "place", volume: "0" }),
    makeItem({ id: 2, name: "CALI CLOSET", kind: "place", volume: "1" }),
    makeItem({ id: 3, name: "Large Red Black Box", volume: "2" }),
    makeItem({ id: 4, name: "Thick Blue Blanket", volume: "2", tags: ["Furniture: Bedding"] }),
    makeItem({ id: 5, name: "VT", kind: "place", volume: "0" }),
    makeItem({ id: 6, name: "Standing Desk", volume: "1" }),
    makeItem({ id: 7, name: "Standing Desk Legs", volume: "", matter: "6" }),
  ];
}

export const PACKED_FIELD: FieldDefinition = {
  key: "packed",
  label: "Packed",
  type: "boolean",
  defaultValue: false,
  createdAt: "2026-01-01T00:00:00.000Z",
};

/** Deterministic bag-of-letters vectors: similar spellings give similar vectors. */
export class FakeEmbeddingModel implements EmbeddingModel {
  readonly modelId = "fake";

  async embedDocuments(texts: string[]): Promise<number[][]> {
    return texts.map((text) => this.vectorOf(text));
  }

  async embedQuery(text: string): Promise<number[]> {
    return this.vectorOf(text);
  }

  async isAvailable(): Promise<boolean> {
    return true;
  }

  private vectorOf(text: string): number[] {
    const vector = new Array<number>(26).fill(0);
    for (const character of text.toLowerCase()) {
      const index = character.charCodeAt(0) - 97;
      if (index >= 0 && index < 26) vector[index] = (vector[index] as number) + 1;
    }
    return vector;
  }
}

export const FAKE_CLAUDE_COMMAND = [
  "node",
  fileURLToPath(new URL("./fakeClaude.ts", import.meta.url)),
];

export interface TestHarness {
  services: AppServices;
  storage: JsonFileStorage;
  directory: string;
  authGuard: SubscriptionAuthGuard;
  /** Stops the HTTP server the fake Claude Code talks to. */
  close: () => Promise<void>;
}

/**
 * Real services over a fresh temporary JSON store and a real HTTP server, with
 * fake embeddings and a fake `claude` CLI (tests/support/fakeClaude.ts).
 */
export async function createTestHarness(
  options: { items?: Item[]; fields?: FieldDefinition[] } = {},
): Promise<TestHarness> {
  const directory = await mkdtemp(join(tmpdir(), "storage-tree-test-"));
  const storage = await JsonFileStorage.open(directory);
  await storage.items.save(options.items ?? sampleItems());
  await storage.fields.save(options.fields ?? []);
  await storage.tags.save([{ name: "Furniture: Bedding", description: "" }]);

  const authGuard = new SubscriptionAuthGuard(FAKE_CLAUDE_COMMAND);
  // The engine needs the server's port, which is only known once it listens.
  let port = 0;
  const services = await createAppServices({
    storage,
    embeddingModel: new FakeEmbeddingModel(),
    embeddingCachePath: join(directory, "embeddings.json"),
    createAssistantEngine: (dependencies) =>
      new ClaudeCodeEngine(
        {
          command: FAKE_CLAUDE_COMMAND,
          model: null,
          effort: null,
          workingDirectory: join(directory, "assistant"),
          get mcpBaseUrl() {
            return `http://127.0.0.1:${port}/mcp`;
          },
          clientHeaders: { [CLIENT_HEADER]: "test" },
          turnTimeoutMilliseconds: 5000,
        },
        { ...dependencies, authGuard },
      ),
  });

  const app = createHttpApp(services, { accessToken: "test-token", port: 0 });
  const server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" });
  await new Promise((resolve) => server.once("listening", resolve));
  port = (server.address() as AddressInfo).port;
  // Tests that never call close() must not keep the test process alive.
  server.unref();

  const close = () => new Promise<void>((resolve) => server.close(() => resolve()));
  return { services, storage, directory, authGuard, close };
}
