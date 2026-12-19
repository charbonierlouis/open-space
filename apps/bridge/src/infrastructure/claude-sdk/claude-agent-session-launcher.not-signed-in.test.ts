import type { Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import type { SessionCallbacks } from "../../application/ports/agent-session-launcher";
import type { SessionMessage } from "../../domain/sessions/session-message";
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
  (messages: unknown[], failure?: unknown): QueryFn =>
  () => {
    async function* gen() {
      for (const m of messages) yield m as SDKMessage;
      if (failure !== undefined) throw failure;
    }
    return Object.assign(gen(), { close: () => {} }) as unknown as Query;
  };

async function collect(launcher: ClaudeAgentSessionLauncher): Promise<SessionMessage[]> {
  const out: SessionMessage[] = [];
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
  for await (const message of stream) out.push(message);
  return out;
}

describe("ClaudeAgentSessionLauncher : non connecté (#216)", () => {
  it("le processus du SDK qui plante avec « Not logged in » : not_signed_in", async () => {
    const out = await collect(
      new ClaudeAgentSessionLauncher(
        queryOf([], new Error("Claude Code process exited: Not logged in · Please run /login")),
      ),
    );
    expect(out).toEqual([
      {
        kind: "failed",
        reason: "not_signed_in",
        message: "Claude n'est pas connecté sur cet ordinateur",
      },
    ]);
  });

  it("une autre panne reste execution_error avec son message", async () => {
    const out = await collect(new ClaudeAgentSessionLauncher(queryOf([], new Error("réseau"))));
    expect(out).toEqual([{ kind: "failed", reason: "execution_error", message: "réseau" }]);
  });

  it("authentification refusée signalée par le SDK puis résultat en erreur : not_signed_in", async () => {
    const out = await collect(
      new ClaudeAgentSessionLauncher(
        queryOf([
          {
            type: "assistant",
            error: "authentication_failed",
            message: { content: [{ type: "text", text: "Please run /login" }] },
          },
          {
            type: "result",
            subtype: "success",
            is_error: true,
            result: "Something went wrong",
            usage: {},
          },
        ]),
      ),
    );
    expect(out.at(-1)).toMatchObject({ kind: "failed", reason: "not_signed_in" });
  });

  it("échec d'authentification d'un outil tiers (serveur MCP) : reste execution_error", async () => {
    const out = await collect(
      new ClaudeAgentSessionLauncher(
        queryOf([], new Error("MCP server github: authentication failed")),
      ),
    );
    expect(out).toEqual([
      {
        kind: "failed",
        reason: "execution_error",
        message: "MCP server github: authentication failed",
      },
    ]);
  });
});
