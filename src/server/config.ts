import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { findClaudeExecutable } from "./adapters/claudeCode/claudeCodeProcess.ts";

export interface AppConfig {
  port: number;
  host: string;
  dataDirectory: string;
  storage: "json" | "google";
  google: {
    clientSecretPath: string;
    tokenPath: string;
    locationPath: string;
  };
  embeddings: { ollamaUrl: string; model: string };
  /** The assistant always runs through the local Claude Code CLI on the claude.ai subscription. */
  assistant: {
    /** CLI executable, or null when Claude Code is not installed. */
    claudeExecutable: string | null;
    /** --model alias or name; null uses Claude Code's own default. */
    model: string | null;
    effort: (typeof EFFORT_LEVELS)[number] | null;
    workingDirectory: string;
    turnTimeoutMilliseconds: number;
  };
  webDirectory: string;
}

const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;

/** Reads configuration from the environment (and `.env` when present). */
export function loadConfig(): AppConfig {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const environment = process.env;

  const dataDirectory = resolve(environment.DATA_DIR ?? "data");
  const googleDirectory = join(dataDirectory, "google");
  const locationPath = join(googleDirectory, "location.json");
  const requestedStorage = environment.STORAGE;
  const storage =
    requestedStorage === "json" || requestedStorage === "google"
      ? requestedStorage
      : existsSync(locationPath)
        ? "google"
        : "json";

  const effort = EFFORT_LEVELS.find((level) => level === environment.CLAUDE_EFFORT) ?? null;

  return {
    port: Number(environment.PORT ?? 4780),
    host: environment.HOST ?? "0.0.0.0",
    dataDirectory,
    storage,
    google: {
      clientSecretPath: join(googleDirectory, "oauth-client.json"),
      tokenPath: join(googleDirectory, "token.json"),
      locationPath,
    },
    embeddings: {
      ollamaUrl: environment.OLLAMA_URL ?? "http://127.0.0.1:11434",
      model: environment.EMBEDDING_MODEL ?? "embeddinggemma",
    },
    assistant: {
      claudeExecutable: environment.CLAUDE_PATH ?? findClaudeExecutable(environment),
      model: environment.CLAUDE_MODEL || null,
      effort,
      workingDirectory: join(dataDirectory, "assistant"),
      turnTimeoutMilliseconds: Number(environment.ASSISTANT_TIMEOUT_SECONDS ?? 300) * 1000,
    },
    webDirectory: resolve("dist/web"),
  };
}
