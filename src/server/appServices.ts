import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ClaudeCodeEngine } from "./adapters/claudeCode/claudeCodeEngine.ts";
import { SubscriptionAuthGuard } from "./adapters/claudeCode/subscriptionAuthGuard.ts";
import { FileEmbeddingCache } from "./adapters/local/fileEmbeddingCache.ts";
import {
  EMBEDDING_GEMMA_PREFIXES,
  OllamaEmbeddingModel,
} from "./adapters/ollama/ollamaEmbeddingModel.ts";
import { McpToolGateway } from "./adapters/mcp/mcpToolGateway.ts";
import type { AgentTool } from "./ai/agentTool.ts";
import type { AssistantEngine } from "./ai/assistantEngine.ts";
import { ChatAgent } from "./ai/chatAgent.ts";
import { buildSystemPrompt } from "./ai/systemPrompt.ts";
import { ToolRunner } from "./ai/toolRunner.ts";
import {
  listFeatureRequestsTool,
  recordFeatureRequestTool,
} from "./ai/tools/featureRequestTools.ts";
import { getItemTool, listInsideTool, searchItemsTool } from "./ai/tools/inventoryReadTools.ts";
import { listProposalsTool, proposeChangesTool } from "./ai/tools/proposalTools.ts";
import type { AppConfig } from "./config.ts";
import { InventoryValidator } from "./domain/validation/inventoryValidator.ts";
import type { EmbeddingModel } from "./search/embeddingModel.ts";
import { SearchService } from "./search/searchService.ts";
import { SemanticIndex } from "./search/semanticIndex.ts";
import { AppEvents } from "./services/appEvents.ts";
import { ConversationService } from "./services/conversationService.ts";
import { FeatureRequestService } from "./services/featureRequestService.ts";
import { InventoryService } from "./services/inventoryService.ts";
import { PersistenceQueue } from "./services/persistenceQueue.ts";
import { ProposalService } from "./services/proposalService.ts";
import { ConflictError } from "./services/serviceErrors.ts";
import { GoogleApiClient } from "./storage/google/googleApiClient.ts";
import { loadAuthorizedClient } from "./storage/google/googleAuth.ts";
import {
  type GoogleStorageLocation,
  GoogleSheetsStorage,
} from "./storage/google/googleSheetsStorage.ts";
import { JsonFileStorage } from "./storage/json/jsonFileStorage.ts";
import type { StorageBackend } from "./storage/ports.ts";
import { CLIENT_HEADER } from "./http/accessControl.ts";

export interface AppServices {
  storage: StorageBackend;
  events: AppEvents;
  persistence: PersistenceQueue;
  inventory: InventoryService;
  proposals: ProposalService;
  conversations: ConversationService;
  featureRequests: FeatureRequestService;
  semanticIndex: SemanticIndex;
  chat: ChatAgent;
  /** Serves the assistant's tools to Claude Code over MCP. */
  toolGateway: McpToolGateway;
  /** Re-reads everything from storage; refused while local changes are not yet saved. */
  reloadFromStorage: () => Promise<void>;
}

/** What an assistant engine may use; given to the engine factory once services exist. */
export interface AssistantEngineDependencies {
  conversations: ConversationService;
  photos: StorageBackend["photos"];
  toolGateway: McpToolGateway;
  toolRunner: ToolRunner;
  systemPrompt: () => string;
}

/** Pluggable adapters; tests and alternative setups pass their own. */
export interface AppAdapters {
  storage: StorageBackend;
  embeddingModel: EmbeddingModel;
  createAssistantEngine: (dependencies: AssistantEngineDependencies) => AssistantEngine;
  embeddingCachePath: string;
}

export const AGENT_TOOLS: AgentTool[] = [
  searchItemsTool,
  getItemTool,
  listInsideTool,
  proposeChangesTool,
  listProposalsTool,
  recordFeatureRequestTool,
  listFeatureRequestsTool,
] as AgentTool[];

/** Builds the default adapters from configuration: the one place that picks concrete implementations. */
export async function createDefaultAdapters(config: AppConfig): Promise<AppAdapters> {
  const command = config.assistant.claudeExecutable ? [config.assistant.claudeExecutable] : [];
  const authGuard = new SubscriptionAuthGuard(command);
  await authGuard.check();

  return {
    storage: await openStorage(config),
    embeddingModel: new OllamaEmbeddingModel({
      baseUrl: config.embeddings.ollamaUrl,
      model: config.embeddings.model,
      ...(config.embeddings.model.startsWith("embeddinggemma")
        ? EMBEDDING_GEMMA_PREFIXES
        : { queryPrefix: "", documentPrefix: "" }),
    }),
    createAssistantEngine: (dependencies) =>
      new ClaudeCodeEngine(
        {
          command,
          model: config.assistant.model,
          effort: config.assistant.effort,
          workingDirectory: config.assistant.workingDirectory,
          mcpBaseUrl: `http://127.0.0.1:${config.port}/mcp`,
          clientHeaders: { [CLIENT_HEADER]: "claude-code" },
          turnTimeoutMilliseconds: config.assistant.turnTimeoutMilliseconds,
        },
        { ...dependencies, authGuard },
      ),
    embeddingCachePath: join(config.dataDirectory, "cache", "embeddings.json"),
  };
}

export async function openStorage(config: AppConfig): Promise<StorageBackend> {
  if (config.storage === "json")
    return JsonFileStorage.open(join(config.dataDirectory, "local-db"));

  const location = JSON.parse(
    await readFile(config.google.locationPath, "utf8"),
  ) as GoogleStorageLocation;
  const auth = await loadAuthorizedClient(config.google);
  return GoogleSheetsStorage.open(
    new GoogleApiClient(auth),
    location,
    join(config.dataDirectory, "cache", "photos"),
  );
}

/** Composition root: wires services together and loads persisted state. */
export async function createAppServices(adapters: AppAdapters): Promise<AppServices> {
  const { storage } = adapters;
  const events = new AppEvents();
  const persistence = new PersistenceQueue(undefined, (status) =>
    events.emit("storage-status", status),
  );
  const semanticIndex = new SemanticIndex(
    adapters.embeddingModel,
    await FileEmbeddingCache.open(adapters.embeddingCachePath),
  );
  const search = new SearchService(semanticIndex);

  const inventory = new InventoryService({
    storage,
    validator: new InventoryValidator(),
    search,
    persistence,
    events,
  });
  const proposals = new ProposalService(storage, inventory, persistence, events);
  const conversations = new ConversationService(storage, persistence);
  const featureRequests = new FeatureRequestService(storage, persistence);

  await inventory.load();
  await Promise.all([proposals.load(), conversations.load(), featureRequests.load()]);

  const toolRunner = new ToolRunner(AGENT_TOOLS, {
    inventory,
    proposals,
    featureRequests,
    conversations,
  });
  const toolGateway = new McpToolGateway(toolRunner, storage.photos);
  const engine = adapters.createAssistantEngine({
    conversations,
    photos: storage.photos,
    toolGateway,
    toolRunner,
    systemPrompt: () => buildSystemPrompt(inventory.current()),
  });
  const chat = new ChatAgent({ engine, proposals, conversations, events });

  const reloadFromStorage = async () => {
    await persistence.flush();
    if (!persistence.isSettled()) {
      throw new ConflictError(
        "Some changes are not saved to storage yet; reloading now would lose them. Try again shortly.",
      );
    }
    await inventory.load();
    await Promise.all([proposals.load(), conversations.load(), featureRequests.load()]);
    events.emit("inventory-changed", { version: inventory.currentVersion() });
  };

  return {
    storage,
    events,
    persistence,
    inventory,
    proposals,
    conversations,
    featureRequests,
    semanticIndex,
    chat,
    toolGateway,
    reloadFromStorage,
  };
}
