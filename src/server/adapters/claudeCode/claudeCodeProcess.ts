import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { createInterface } from "node:readline";

/**
 * Variables that would make the Claude Code CLI bill an API account or another
 * provider instead of the claude.ai subscription, plus the markers of a parent
 * Claude Code session. They are always removed from the child environment.
 */
export const BILLING_ENVIRONMENT_VARIABLES = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_BASE_URL",
  "ANTHROPIC_PROFILE",
  "CLAUDE_CODE_USE_BEDROCK",
  "CLAUDE_CODE_USE_VERTEX",
  "CLAUDE_CODE_USE_FOUNDRY",
  "CLAUDECODE",
  "CLAUDE_CODE_ENTRYPOINT",
] as const;

export function subscriptionOnlyEnvironment(
  environment: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const cleaned = { ...environment };
  for (const name of BILLING_ENVIRONMENT_VARIABLES) delete cleaned[name];
  return cleaned;
}

/** Finds the `claude` executable on PATH or in its default install location. */
export function findClaudeExecutable(environment: NodeJS.ProcessEnv = process.env): string | null {
  const candidates = (environment.PATH ?? "")
    .split(delimiter)
    .filter(Boolean)
    .map((directory) => join(directory, "claude"));
  candidates.push(join(homedir(), ".local", "bin", "claude"));
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

export interface ProcessRunOptions {
  /** Executable followed by its fixed leading arguments (tests use ["node", "fakeClaude.ts"]). */
  command: string[];
  args: string[];
  stdin: string;
  workingDirectory: string;
  timeoutMilliseconds: number;
  /** Called for every JSON line on stdout. Return "stop" to kill the process immediately. */
  onEvent: (event: Record<string, unknown>) => "continue" | "stop";
}

export interface ProcessRunResult {
  exitCode: number | null;
  stderr: string;
  stoppedEarly: boolean;
  timedOut: boolean;
}

/** Runs the CLI with the subscription-only environment and streams its JSON output lines. */
export function runClaudeProcess(options: ProcessRunOptions): Promise<ProcessRunResult> {
  const [executable, ...leadingArgs] = options.command;
  if (!executable) throw new Error("No Claude Code command configured");

  const child = spawn(executable, [...leadingArgs, ...options.args], {
    cwd: options.workingDirectory,
    env: subscriptionOnlyEnvironment(),
    stdio: ["pipe", "pipe", "pipe"],
  });

  let stderr = "";
  let stoppedEarly = false;
  let timedOut = false;
  child.stderr.on("data", (chunk: Buffer) => (stderr = (stderr + chunk.toString()).slice(-4000)));

  const lines = createInterface({ input: child.stdout });
  lines.on("line", (line) => {
    if (stoppedEarly) return;
    const event = parseJsonLine(line);
    if (event && options.onEvent(event) === "stop") {
      stoppedEarly = true;
      child.kill("SIGKILL");
    }
  });

  const timer = setTimeout(() => {
    timedOut = true;
    child.kill("SIGKILL");
  }, options.timeoutMilliseconds);

  child.stdin.end(options.stdin);
  return new Promise((resolve, reject) => {
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (exitCode) => {
      clearTimeout(timer);
      resolve({ exitCode, stderr, stoppedEarly, timedOut });
    });
  });
}

function parseJsonLine(line: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(line);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
