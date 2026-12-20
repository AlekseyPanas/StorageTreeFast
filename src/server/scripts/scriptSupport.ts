import { parseArgs } from "node:util";
import type { AppConfig } from "../config.ts";
import { loadConfig } from "../config.ts";
import { openStorage } from "../appServices.ts";
import type { StorageBackend } from "../storage/ports.ts";

/** Parses --flag value arguments shared by the command line scripts. */
export function readArguments<Options extends Record<string, { type: "string" | "boolean" }>>(
  options: Options,
) {
  return parseArgs({ options, allowPositionals: false }).values;
}

/** Opens a specific storage kind regardless of what the app would pick by default. */
export async function openStorageOfKind(
  kind: string | undefined,
  config: AppConfig = loadConfig(),
): Promise<StorageBackend> {
  const storage = kind === "google" || kind === "json" ? kind : config.storage;
  return openStorage({ ...config, storage });
}

export function runScript(main: () => Promise<void>): void {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
