import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { subscriptionOnlyEnvironment } from "./claudeCodeProcess.ts";

const runFile = promisify(execFile);
const RECHECK_MILLISECONDS = 5 * 60 * 1000;

/** Raised whenever anything suggests a call would not be billed to the claude.ai subscription. */
export class SubscriptionAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SubscriptionAuthError";
  }
}

export interface SubscriptionStatus {
  ok: boolean;
  /** e.g. "claude.ai max_5x" */
  plan: string;
  problem: string | null;
}

interface AuthStatusOutput {
  loggedIn?: boolean;
  authMethod?: string;
  subscriptionType?: string;
  planTier?: string;
}

/**
 * Confirms that the Claude Code CLI is signed in with a claude.ai subscription,
 * as seen with the same scrubbed environment the assistant runs with. Checked
 * at startup and again before turns once the last check is a few minutes old.
 */
export class SubscriptionAuthGuard {
  private readonly command: string[];
  private lastStatus: SubscriptionStatus = { ok: false, plan: "", problem: "Not checked yet" };
  private lastCheckedAt = 0;

  constructor(command: string[]) {
    this.command = command;
  }

  current(): SubscriptionStatus {
    return this.lastStatus;
  }

  /** Throws SubscriptionAuthError unless the subscription login is confirmed. */
  async ensureSubscription(): Promise<void> {
    if (!this.lastStatus.ok || Date.now() - this.lastCheckedAt > RECHECK_MILLISECONDS)
      await this.check();
    if (!this.lastStatus.ok)
      throw new SubscriptionAuthError(this.lastStatus.problem ?? "Subscription check failed");
  }

  /** Marks the subscription as unusable, e.g. when a run reported an API key. */
  reportProblem(problem: string): void {
    this.lastStatus = { ok: false, plan: this.lastStatus.plan, problem };
    this.lastCheckedAt = Date.now();
  }

  async check(): Promise<SubscriptionStatus> {
    this.lastStatus = await this.readStatus();
    this.lastCheckedAt = Date.now();
    return this.lastStatus;
  }

  private async readStatus(): Promise<SubscriptionStatus> {
    const [executable, ...leadingArgs] = this.command;
    if (!executable)
      return failure(
        "Claude Code CLI not found. Install Claude Code and sign in with your subscription.",
      );

    let output: AuthStatusOutput;
    try {
      const { stdout } = await runFile(executable, [...leadingArgs, "auth", "status"], {
        env: subscriptionOnlyEnvironment(),
        timeout: 20_000,
      });
      output = JSON.parse(stdout) as AuthStatusOutput;
    } catch (error) {
      return failure(`Could not read \`claude auth status\`: ${(error as Error).message}`);
    }

    if (!output.loggedIn)
      return failure(
        "Claude Code is not signed in. Run `claude` and use /login with your claude.ai account.",
      );
    if (output.authMethod !== "claude.ai") {
      return failure(
        `Claude Code is signed in with "${output.authMethod}", not a claude.ai subscription. ` +
          "Run `claude`, then /login and choose your claude.ai account.",
      );
    }
    const plan = `claude.ai ${output.planTier ?? output.subscriptionType ?? "subscription"}`;
    return { ok: true, plan, problem: null };
  }
}

function failure(problem: string): SubscriptionStatus {
  return { ok: false, plan: "", problem };
}
