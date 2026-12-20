/**
 * Stand-in for the `claude` CLI in tests. Behaviour is chosen with
 * FAKE_CLAUDE_SCENARIO; every call's arguments and stdin are appended to
 * FAKE_CLAUDE_LOG so tests can check exactly what the app sent.
 */

import { appendFileSync } from "node:fs";

const args = process.argv.slice(2);
const scenario = process.env.FAKE_CLAUDE_SCENARIO ?? "reply";
const logPath = process.env.FAKE_CLAUDE_LOG;

function emit(event: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(event)}\n`);
}

function argumentAfter(flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
}

async function readStdin(): Promise<string> {
  let text = "";
  for await (const chunk of process.stdin) text += String(chunk);
  return text;
}

async function callMcpTool(toolName: string, input: unknown): Promise<string> {
  const config = JSON.parse(argumentAfter("--mcp-config") ?? "{}") as {
    mcpServers: Record<string, { url: string; headers: Record<string, string> }>;
  };
  const server = Object.values(config.mcpServers)[0];
  if (!server) throw new Error("no MCP server configured");

  const post = async (body: unknown) => {
    const response = await fetch(server.url, {
      method: "POST",
      headers: {
        ...server.headers,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify(body),
    });
    return (await response.json()) as { result?: { content: { text: string }[] }; error?: unknown };
  };
  await post({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "fake-claude", version: "1" },
    },
  });
  const reply = await post({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: toolName, arguments: input },
  });
  return reply.result?.content[0]?.text ?? JSON.stringify(reply.error);
}

async function main(): Promise<void> {
  if (args[0] === "auth" && args[1] === "status") {
    const method = process.env.FAKE_CLAUDE_AUTH_METHOD ?? "claude.ai";
    process.stdout.write(
      JSON.stringify({ loggedIn: true, authMethod: method, planTier: "max_5x" }),
    );
    return;
  }

  const stdin = await readStdin();
  if (logPath) {
    appendFileSync(
      logPath,
      `${JSON.stringify({ args, stdin, apiKeyVisible: Boolean(process.env.ANTHROPIC_API_KEY) })}\n`,
    );
  }
  const sessionId = argumentAfter("--session-id") ?? argumentAfter("--resume") ?? "none";

  if (scenario === "api-key") {
    emit({
      type: "system",
      subtype: "init",
      apiKeySource: "ANTHROPIC_API_KEY",
      session_id: sessionId,
    });
    await new Promise((resolve) => setTimeout(resolve, 10_000)); // must be killed before this
    emit({ type: "result", is_error: false, result: "billed to the API!" });
    return;
  }

  emit({ type: "system", subtype: "init", apiKeySource: "none", session_id: sessionId });
  if (scenario === "missing-session" && args.includes("--resume")) {
    emit({
      type: "result",
      is_error: true,
      subtype: "error_during_execution",
      result: `No conversation found with session ID: ${sessionId}`,
    });
    return;
  }
  if (scenario === "tool") {
    const output = await callMcpTool(
      process.env.FAKE_CLAUDE_TOOL ?? "",
      JSON.parse(process.env.FAKE_CLAUDE_TOOL_INPUT ?? "{}"),
    );
    emit({
      type: "result",
      is_error: false,
      result: `Tool said: ${output}`,
      session_id: sessionId,
    });
    return;
  }
  emit({
    type: "result",
    is_error: false,
    result: "Hello from Claude Code",
    session_id: sessionId,
  });
}

void main();
