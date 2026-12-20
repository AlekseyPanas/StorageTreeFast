import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { compress } from "hono/compress";
import { HTTPException } from "hono/http-exception";
import { streamSSE } from "hono/streaming";
import { SERVER_EVENTS } from "../../shared/api/contracts.ts";
import type { AppServices } from "../appServices.ts";
import { buildConnectInfo } from "../network/connectInfo.ts";
import { SubscriptionAuthError } from "../adapters/claudeCode/subscriptionAuthGuard.ts";
import { ConflictError, NotFoundError } from "../services/serviceErrors.ts";
import { accessControl } from "./accessControl.ts";
import { chatRoutes } from "./routes/chatRoutes.ts";
import { inventoryRoutes } from "./routes/inventoryRoutes.ts";
import { photoRoutes } from "./routes/photoRoutes.ts";

export interface HttpAppOptions {
  accessToken: string;
  port: number;
  /** Built web client; omitted in tests. */
  webDirectory?: string;
}

const KEEP_ALIVE_MILLISECONDS = 25_000;

export function createHttpApp(services: AppServices, options: HttpAppOptions): Hono {
  const app = new Hono();

  app.use("*", accessControl(options.accessToken));
  app.use("/api/*", compress());

  app.route("/api", inventoryRoutes(services));
  app.route("/api", chatRoutes(services));
  app.route("/api", photoRoutes(services));

  /** MCP endpoint for the local Claude Code process; the token in the path binds it to one chat turn. */
  app.all("/mcp/:turnToken", (context) =>
    services.toolGateway.handle(context.req.param("turnToken"), context.req.raw),
  );

  app.get("/api/connect", async (context) =>
    context.json(await buildConnectInfo(options.port, options.accessToken)),
  );

  /** Live updates so the phone and the Mac stay in sync without refreshing. */
  app.get("/api/events", (context) =>
    streamSSE(context, async (stream) => {
      const unsubscribers = [
        services.events.subscribe(
          "inventory-changed",
          (payload) =>
            void stream.writeSSE({
              event: SERVER_EVENTS.inventoryChanged,
              data: JSON.stringify(payload),
            }),
        ),
        services.events.subscribe(
          "proposals-changed",
          (payload) =>
            void stream.writeSSE({
              event: SERVER_EVENTS.proposalsChanged,
              data: JSON.stringify(payload),
            }),
        ),
        services.events.subscribe(
          "chat-activity",
          (payload) =>
            void stream.writeSSE({
              event: SERVER_EVENTS.chatActivity,
              data: JSON.stringify(payload),
            }),
        ),
      ];
      stream.onAbort(() => unsubscribers.forEach((unsubscribe) => unsubscribe()));
      while (!stream.aborted) {
        await stream.writeSSE({ event: "ping", data: "" });
        await stream.sleep(KEEP_ALIVE_MILLISECONDS);
      }
    }),
  );

  if (options.webDirectory) {
    app.use("/*", serveStatic({ root: options.webDirectory }));
    // Client-side routes fall back to the app shell.
    app.get("*", serveStatic({ path: `${options.webDirectory}/index.html` }));
  }

  app.onError((error, context) => {
    if (error instanceof HTTPException) return context.json({ error: error.message }, error.status);
    if (error instanceof NotFoundError) return context.json({ error: error.message }, 404);
    if (error instanceof ConflictError) return context.json({ error: error.message }, 409);
    if (error instanceof SubscriptionAuthError) {
      console.error(`!!! ASSISTANT REFUSED: ${error.message}`);
      return context.json({ error: error.message }, 503);
    }
    console.error(error);
    return context.json({ error: error.message }, 500);
  });

  return app;
}
