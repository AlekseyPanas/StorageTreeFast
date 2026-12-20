import { z } from "zod";
import { defineTool } from "../agentTool.ts";

export const recordFeatureRequestTool = defineTool({
  name: "record_feature_request",
  activityLabel: "Recording a feature request",
  description:
    "Records a request to change the app itself, for its developer. Use when the user says something like " +
    '"record this as a feature request", or when they want something the app cannot do. Write `context` for a ' +
    "developer who has not seen this chat: what the user tried, what happened instead, what they expected, " +
    "and concrete examples (item ids, queries).",
  schema: z.object({
    title: z.string().max(120),
    request: z.string().describe("What the user wants, close to their own words"),
    context: z.string().describe("Everything a developer needs to implement it without asking"),
  }),
  async execute(input, context) {
    const request = context.featureRequests.create({
      ...input,
      conversationId: context.conversationId,
    });
    return { recorded: true, id: request.id };
  },
});

export const listFeatureRequestsTool = defineTool({
  name: "list_feature_requests",
  activityLabel: "Reading feature requests",
  description:
    "Lists recorded feature requests, so duplicates can be avoided or an existing one extended.",
  schema: z.object({}),
  async execute(_input, context) {
    return context.featureRequests.list().map(({ id, title, status }) => ({ id, title, status }));
  },
});
