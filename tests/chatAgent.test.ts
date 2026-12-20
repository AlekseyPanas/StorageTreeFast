import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { SubscriptionAuthError } from "../src/server/adapters/claudeCode/subscriptionAuthGuard.ts";
import { createTestHarness, type TestHarness } from "./support/testServices.ts";

const RED_BOX_REQUEST =
  "I just looked inside my @[Large Red Black Box](#3) and found a sleeping bag";

interface LoggedCall {
  args: string[];
  stdin: string;
  apiKeyVisible: boolean;
}

let harness: TestHarness;
let logPath: string;

async function loggedCalls(): Promise<LoggedCall[]> {
  const text = await readFile(logPath, "utf8").catch(() => "");
  return text
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as LoggedCall);
}

function argumentAfter(call: LoggedCall, flag: string): string | undefined {
  const index = call.args.indexOf(flag);
  return index >= 0 ? call.args[index + 1] : undefined;
}

function useScenario(scenario: string, tool?: { name: string; input: unknown }): void {
  process.env.FAKE_CLAUDE_SCENARIO = scenario;
  if (tool) {
    process.env.FAKE_CLAUDE_TOOL = tool.name;
    process.env.FAKE_CLAUDE_TOOL_INPUT = JSON.stringify(tool.input);
  }
}

beforeEach(async () => {
  harness = await createTestHarness();
  logPath = join(harness.directory, "fake-claude.log");
  process.env.FAKE_CLAUDE_LOG = logPath;
});

afterEach(async () => {
  await harness.close();
  for (const name of [
    "FAKE_CLAUDE_SCENARIO",
    "FAKE_CLAUDE_TOOL",
    "FAKE_CLAUDE_TOOL_INPUT",
    "FAKE_CLAUDE_AUTH_METHOD",
    "ANTHROPIC_API_KEY",
  ]) {
    delete process.env[name];
  }
});

describe("assistant on the Claude subscription", () => {
  it("answers through Claude Code without ever passing an API key", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-should-never-be-used";
    useScenario("reply");

    const result = await harness.services.chat.send(null, RED_BOX_REQUEST, []);
    assert.equal(
      result.reply.blocks[0]?.type === "text" && result.reply.blocks[0].text,
      "Hello from Claude Code",
    );

    const [call] = await loggedCalls();
    assert.ok(call);
    assert.equal(
      call.apiKeyVisible,
      false,
      "the API key must be stripped from the CLI environment",
    );
    assert.equal(argumentAfter(call, "--tools"), "", "built-in tools are disabled");
    assert.equal(
      argumentAfter(call, "--setting-sources"),
      "",
      "user settings (hooks, apiKeyHelper) are ignored",
    );
    assert.ok(call.args.includes("--strict-mcp-config"));
    assert.match(
      call.stdin,
      /@Large Red Black Box \[item #3\]/,
      "mentions are expanded for the model",
    );
  });

  it("kills the run and disables the assistant if Claude Code reports an API key", async () => {
    useScenario("api-key");
    const startedAt = Date.now();

    await assert.rejects(harness.services.chat.send(null, "hello", []), SubscriptionAuthError);
    assert.ok(
      Date.now() - startedAt < 4000,
      "the process is stopped immediately, not left to answer",
    );
    assert.equal(harness.services.chat.status().available, false);
    assert.match(harness.services.chat.status().problem ?? "", /API key/);
  });

  it("refuses to run when Claude Code is not signed in with a claude.ai subscription", async () => {
    process.env.FAKE_CLAUDE_AUTH_METHOD = "console";
    useScenario("reply");

    await assert.rejects(
      harness.services.chat.send(null, "hello", []),
      /not a claude\.ai subscription/,
    );
    assert.equal((await loggedCalls()).length, 0, "no model call is made");
  });

  it("lets Claude Code call the app's tools over MCP, producing proposals", async () => {
    useScenario("tool", {
      name: "propose_changes",
      input: {
        changes: [
          {
            action: "create_item",
            ref: "$1",
            name: "Sleeping Bag",
            volume: "3",
            summary: "Add sleeping bag",
            reason: "Found in red box",
          },
        ],
      },
    });

    const result = await harness.services.chat.send(null, RED_BOX_REQUEST, []);
    assert.equal(result.proposals.length, 1);
    assert.equal(result.proposals[0]?.summary, "Add sleeping bag");
    assert.equal(
      harness.services.inventory.current().allItems().length,
      8,
      "nothing is applied before approval",
    );
  });

  it("closes the MCP endpoint when the turn ends", async () => {
    useScenario("reply");
    await harness.services.chat.send(null, "hello", []);
    const [call] = await loggedCalls();
    const config = JSON.parse(argumentAfter(call as LoggedCall, "--mcp-config") as string) as {
      mcpServers: Record<string, { url: string }>;
    };
    const response = await fetch(Object.values(config.mcpServers)[0]?.url as string, {
      method: "POST",
      body: "{}",
    });
    assert.equal(response.status, 404);
  });

  it("continues the same Claude Code session for the next message", async () => {
    useScenario("reply");
    const first = await harness.services.chat.send(null, "hello", []);
    await harness.services.chat.send(first.conversationId, "and again", []);

    const [firstCall, secondCall] = await loggedCalls();
    const sessionId = argumentAfter(firstCall as LoggedCall, "--session-id");
    assert.ok(sessionId);
    assert.equal(argumentAfter(secondCall as LoggedCall, "--resume"), sessionId);
  });

  it("starts a fresh session with a recap when the old one cannot be resumed", async () => {
    useScenario("reply");
    const first = await harness.services.chat.send(null, "where is my red box", []);
    useScenario("missing-session");
    const second = await harness.services.chat.send(first.conversationId, "and the blanket?", []);

    assert.equal(
      second.reply.blocks[0]?.type === "text" && second.reply.blocks[0].text,
      "Hello from Claude Code",
    );
    const calls = await loggedCalls();
    assert.equal(calls.length, 3);
    assert.ok(calls[2]?.args.includes("--session-id"));
    assert.match(
      calls[2]?.stdin ?? "",
      /where is my red box/,
      "the recap carries the earlier messages",
    );
  });

  it("tells the model which proposals were accepted or rejected since its last reply", async () => {
    useScenario("tool", {
      name: "propose_changes",
      input: {
        changes: [
          {
            action: "update_item",
            item_id: 4,
            name: "Blue Blanket",
            summary: "Rename",
            reason: "shorter",
          },
        ],
      },
    });
    const first = await harness.services.chat.send(null, "rename the blue blanket", []);
    harness.services.proposals.reject(first.proposals[0]?.id as string);

    useScenario("reply");
    await harness.services.chat.send(first.conversationId, "never mind", []);
    const lastCall = (await loggedCalls()).at(-1);
    assert.match(lastCall?.stdin ?? "", /Rename\\": rejected/);
  });

  it("records feature requests", async () => {
    useScenario("tool", {
      name: "record_feature_request",
      input: {
        title: "Bulk move",
        request: "Move many items at once",
        context: "User tried to move 12 items",
      },
    });
    await harness.services.chat.send(null, "record this as a feature request", []);
    assert.equal(harness.services.featureRequests.list()[0]?.title, "Bulk move");
  });
});
