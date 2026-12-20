import { Hono } from "hono";
import type {
  ChatMessageView,
  ChatResponse,
  ConversationView,
  ProposalDecisionResponse,
} from "../../../shared/api/contracts.ts";
import type { InventoryOperation } from "../../../shared/domain/operations.ts";
import type { ChatMessage } from "../../../shared/domain/records.ts";
import type { AppServices } from "../../appServices.ts";
import { readJson } from "../readJson.ts";
import {
  chatRequestSchema,
  featureRequestStatusSchema,
  proposalDecisionSchema,
} from "../requestSchemas.ts";

/** Only what the user should see: their words and the assistant's text, never tool plumbing. */
function toMessageView(message: ChatMessage): ChatMessageView {
  return {
    id: message.id,
    role: message.role,
    createdAt: message.createdAt,
    blocks: message.blocks.filter(
      (block) => block.type === "image" || (block.type === "text" && block.audience !== "model"),
    ),
  };
}

export function chatRoutes(services: AppServices): Hono {
  const routes = new Hono();

  routes.get("/conversations", (context) =>
    context.json({ conversations: services.conversations.list() }),
  );

  routes.get("/conversations/:id", (context) => {
    const conversationId = context.req.param("id");
    const conversation = services.conversations.get(conversationId);
    if (!conversation) return context.json({ error: "Chat not found" }, 404);

    const view: ConversationView = {
      conversation,
      messages: services.conversations
        .messages(conversationId)
        .filter((message) => message.visible)
        .map(toMessageView),
      proposals: services.proposals.list(conversationId),
    };
    return context.json(view);
  });

  routes.post("/chat", async (context) => {
    const assistant = services.chat.status();
    if (!assistant.available) {
      return context.json({ error: assistant.problem ?? "The assistant is not available" }, 503);
    }
    const request = await readJson(context, chatRequestSchema);
    const result = await services.chat.send(request.conversationId, request.text, request.photoIds);
    const response: ChatResponse = {
      conversationId: result.conversationId,
      reply: toMessageView(result.reply),
      proposals: result.proposals,
    };
    return context.json(response);
  });

  routes.get("/proposals", (context) => {
    const status = context.req.query("status");
    const proposals = services.proposals
      .list()
      .filter((proposal) => !status || proposal.status === status);
    return context.json({ proposals });
  });

  routes.put("/proposals/:id", async (context) => {
    const { operation } = await readJson(context, proposalDecisionSchema);
    if (!operation) return context.json({ error: "operation is required" }, 400);
    return context.json({
      proposal: services.proposals.edit(context.req.param("id"), operation as InventoryOperation),
    });
  });

  routes.post("/proposals/:id/accept", async (context) => {
    const { operation } = await readJson(context, proposalDecisionSchema);
    const result = await services.proposals.accept(
      context.req.param("id"),
      operation as InventoryOperation | undefined,
    );
    const response: ProposalDecisionResponse = result;
    return context.json(
      response,
      result.errors.length > 0 || result.proposal.status !== "accepted" ? 422 : 200,
    );
  });

  routes.post("/proposals/:id/reject", (context) => {
    const response: ProposalDecisionResponse = {
      proposal: services.proposals.reject(context.req.param("id")),
      errors: [],
    };
    return context.json(response);
  });

  routes.post("/conversations/:id/accept-all", async (context) => {
    const results = await services.proposals.acceptAll(context.req.param("id"));
    return context.json({ results });
  });

  routes.get("/feature-requests", (context) =>
    context.json({ featureRequests: services.featureRequests.list() }),
  );

  routes.patch("/feature-requests/:id", async (context) => {
    const { status } = await readJson(context, featureRequestStatusSchema);
    return context.json({
      featureRequest: services.featureRequests.updateStatus(context.req.param("id"), status),
    });
  });

  return routes;
}
