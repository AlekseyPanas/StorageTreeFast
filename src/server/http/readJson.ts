import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";

/** Parses and validates a JSON body, answering 400 with the reason when it does not fit. */
export async function readJson<Schema extends z.ZodType>(
  context: Context,
  schema: Schema,
): Promise<z.infer<Schema>> {
  let body: unknown;
  try {
    body = await context.req.json();
  } catch {
    throw new HTTPException(400, { message: "Request body must be JSON" });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success)
    throw new HTTPException(400, { message: `Invalid request: ${parsed.error.message}` });
  return parsed.data;
}
