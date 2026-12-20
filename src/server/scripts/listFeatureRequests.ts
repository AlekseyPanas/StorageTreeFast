/**
 * Prints feature requests recorded from the app's chat, as Markdown, so they can
 * be handed to a developer (or Claude Code) with their full context.
 *
 *   npm run requests            open requests
 *   npm run requests -- --all   every request
 */

import { openStorageOfKind, readArguments, runScript } from "./scriptSupport.ts";

runScript(async () => {
  const args = readArguments({ all: { type: "boolean" }, storage: { type: "string" } });
  const storage = await openStorageOfKind(args.storage);
  const requests = (await storage.featureRequests.load()).filter(
    (request) => args.all || request.status === "open",
  );

  if (requests.length === 0) {
    console.log("No open feature requests.");
    return;
  }
  for (const request of requests) {
    console.log(`## ${request.id}: ${request.title} [${request.status}]`);
    console.log(`Recorded ${request.createdAt}\n`);
    console.log(`**Request:** ${request.request}\n`);
    console.log(`**Context:** ${request.context}\n`);
  }
});
