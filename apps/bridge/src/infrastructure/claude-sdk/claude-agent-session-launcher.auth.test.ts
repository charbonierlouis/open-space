import type { Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it, vi } from "vitest";
import type { SessionCallbacks } from "../../application/ports/agent-session-launcher";
import type { SessionSpec } from "../../domain/sessions/session-spec";
import { ClaudeAgentSessionLauncher, type QueryFn } from "./claude-agent-session-launcher";

const spec: SessionSpec = {
  agentId: "a1",
  systemPrompt: "x",
  model: "",
  allowedTools: ["Read"],
  toolApproval: "ask_always",
  workingDirectory: "projet",
};

const callbacks: SessionCallbacks = {
  guard: async () => ({ decision: "none" }),
  askPermission: async () => ({ behavior: "allow" }),
  recordVerdict: () => ({ accepted: true }),
  declareDeliverable: () => ({ accepted: true }),
  reportMcpServers: () => {},
  runBrowserTool: async () => ({ ok: false, message: "" }),
};

const queryOf =
  (messages: unknown[]): QueryFn =>
  () => {
    async function* gen() {
      for (const m of messages) yield m as SDKMessage;
    }
    return Object.assign(gen(), { close: () => {} }) as unknown as Query;
  };

async function drain(launcher: ClaudeAgentSessionLauncher): Promise<void> {
  const stream = launcher.launch(
    {
      spec,
      prompt: "go",
      stepKind: "work",
      cwd: "/ws/projet",
      tools: [],
      unavailableTools: [],
      browser: false,
    },
    callbacks,
    new AbortController().signal,
  );
  for await (const message of stream) void message;
}

const failedAuth = {
  type: "assistant",
  error: "authentication_failed",
  message: { content: [{ type: "text", text: "Please run /login" }] },
};

describe("ClaudeAgentSessionLauncher : session Claude expirée", () => {
  it("signale une authentification échouée du SDK", async () => {
    const onAuthenticationFailed = vi.fn();
    await drain(new ClaudeAgentSessionLauncher(queryOf([failedAuth]), { onAuthenticationFailed }));
    expect(onAuthenticationFailed).toHaveBeenCalledTimes(1);
  });

  it("ne signale rien pour une autre erreur ni sans erreur", async () => {
    const onAuthenticationFailed = vi.fn();
    await drain(
      new ClaudeAgentSessionLauncher(
        queryOf([
          { ...failedAuth, error: "rate_limit" },
          { type: "assistant", message: { content: [] } },
        ]),
        { onAuthenticationFailed },
      ),
    );
    expect(onAuthenticationFailed).not.toHaveBeenCalled();
  });
});
