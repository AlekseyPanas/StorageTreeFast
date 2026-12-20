import { existsSync } from "node:fs";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { createAppServices, createDefaultAdapters } from "./appServices.ts";
import { loadConfig } from "./config.ts";
import { createHttpApp } from "./http/httpApp.ts";
import { loadOrCreateAccessToken } from "./network/accessToken.ts";
import { printConnectBanner } from "./network/connectInfo.ts";

async function main(): Promise<void> {
  const config = loadConfig();
  const adapters = await createDefaultAdapters(config);
  const services = await createAppServices(adapters);
  const accessToken = await loadOrCreateAccessToken(join(config.dataDirectory, "access-token.txt"));

  const webDirectory = existsSync(config.webDirectory) ? config.webDirectory : undefined;
  if (!webDirectory)
    console.warn("Web client not built yet; run `npm run build` (or use `npm start`).");

  const app = createHttpApp(services, { accessToken, port: config.port, webDirectory });
  serve({ fetch: app.fetch, port: config.port, hostname: config.host }, () => {
    console.log(`Storage: ${services.storage.description}`);
    console.log(`Items loaded: ${services.inventory.current().allItems().length}`);
    const assistant = services.chat.status();
    if (assistant.available) console.log(`Assistant: ${assistant.description} (no API billing)`);
    else console.error(`\n!!! ASSISTANT DISABLED: ${assistant.problem}\n`);
    if (process.env.ANTHROPIC_API_KEY) {
      console.warn(
        "Note: ANTHROPIC_API_KEY is set; it is never passed to Claude Code, which uses your subscription.",
      );
    }
    void printConnectBanner(config.port, accessToken);
  });

  // Make sure queued writes reach storage before exiting.
  const shutdown = async () => {
    console.log("\nSaving pending changes...");
    await services.persistence.flush();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
