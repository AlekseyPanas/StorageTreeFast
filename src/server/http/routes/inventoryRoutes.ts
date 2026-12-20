import { Hono } from "hono";
import type { OperationsResponse, SearchResponse } from "../../../shared/api/contracts.ts";
import type { InventoryOperation } from "../../../shared/domain/operations.ts";
import type { AppServices } from "../../appServices.ts";
import { operationsRequestSchema } from "../requestSchemas.ts";
import { readJson } from "../readJson.ts";
import { presentSnapshot } from "../snapshotPresenter.ts";

export function inventoryRoutes(services: AppServices): Hono {
  const routes = new Hono();

  routes.get("/state", (context) => context.json(presentSnapshot(services)));

  routes.get("/search", async (context) => {
    const query = context.req.query("q") ?? "";
    const outcome = await services.inventory.search(query);
    const response: SearchResponse = {
      query,
      hits: outcome.hits,
      semanticAvailable: outcome.semanticAvailable,
    };
    return context.json(response);
  });

  /** Direct edits from the UI. All operations in one request succeed or fail together. */
  routes.post("/operations", async (context) => {
    const { operations } = await readJson(context, operationsRequestSchema);
    const result = await services.inventory.execute(operations as InventoryOperation[], "user");
    const response: OperationsResponse = result.ok
      ? {
          ok: true,
          summaries: result.changes.map((change) => change.summary),
          version: result.version,
        }
      : { ok: false, errors: result.errors, message: result.message };
    return context.json(response, result.ok ? 200 : 422);
  });

  routes.post("/next-item-id", (context) =>
    context.json({ itemId: services.inventory.allocateItemIds(1)[0] }),
  );

  routes.get("/history", (context) => {
    const limit = Number(context.req.query("limit") ?? 100);
    return context.json({ entries: services.inventory.recentHistory(limit) });
  });

  routes.post("/history/:id/undo", async (context) => {
    const result = await services.inventory.undo(context.req.param("id"));
    const response: OperationsResponse = result.ok
      ? {
          ok: true,
          summaries: result.changes.map((change) => change.summary),
          version: result.version,
        }
      : { ok: false, errors: result.errors, message: result.message };
    return context.json(response, result.ok ? 200 : 422);
  });

  /** Re-reads storage, e.g. after editing the spreadsheet by hand. */
  routes.post("/reload", async (context) => {
    await services.reloadFromStorage();
    return context.json({ ok: true, version: services.inventory.currentVersion() });
  });

  return routes;
}
