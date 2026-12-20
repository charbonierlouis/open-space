import type { Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import type {
  LaunchRequest,
  SessionCallbacks,
} from "../../application/ports/agent-session-launcher";
import { DECLARE_DELIVERABLE_TOOL_NAME } from "../../domain/sessions/deliverable-tool";
import { ClaudeAgentSessionLauncher, type QueryFn } from "./claude-agent-session-launcher";

const callbacks: SessionCallbacks = {
  guard: async () => ({ decision: "none" }),
  askPermission: async () => ({ behavior: "allow" }),
  recordVerdict: () => ({ accepted: true }),
  declareDeliverable: () => ({ accepted: true }),
  reportMcpServers: () => {},
  runBrowserTool: async () => ({ ok: true, text: "ok" }),
};

function launch(over: Partial<LaunchRequest> = {}): Options {
  let captured: Options | undefined;
  const queryFn: QueryFn = (params) => {
    captured = params.options;
    async function* gen() {
      yield* [] as SDKMessage[];
    }
    return Object.assign(gen(), { close: () => {} }) as unknown as Query;
  };
  new ClaudeAgentSessionLauncher(queryFn).launch(
    {
      spec: {
        agentId: "a1",
        systemPrompt: "Sois bref",
        model: "",
        allowedTools: ["Read"],
        toolApproval: "ask_always",
        workingDirectory: "projet",
      },
      prompt: "go",
      stepKind: "work",
      cwd: "/ws/projet",
      tools: [],
      unavailableTools: [],
      browser: false,
      ...over,
    },
    callbacks,
    new AbortController().signal,
  );
  return captured!;
}

describe("ClaudeAgentSessionLauncher — livrables (#124)", () => {
  it("le nom complet de l'outil est mcp__open_space_deliverables__declare_deliverable", () => {
    expect(DECLARE_DELIVERABLE_TOOL_NAME).toBe("mcp__open_space_deliverables__declare_deliverable");
  });

  it.each(["work", "check"] as const)(
    "étape %s : serveur en processus chargé et son outil auto-approuvé (sans effet de bord)",
    (stepKind) => {
      const options = launch({ stepKind });
      expect(options.mcpServers?.open_space_deliverables).toMatchObject({
        type: "sdk",
        name: "open_space_deliverables",
      });
      expect(options.allowedTools).toContain(DECLARE_DELIVERABLE_TOOL_NAME);
    },
  );

  it("un outil relié ne peut pas masquer le serveur des livrables", () => {
    const options = launch({
      tools: [{ kind: "stdio", id: "open_space_deliverables", command: "/usr/bin/x", args: [] }],
    });
    expect(options.mcpServers?.open_space_deliverables).toMatchObject({ type: "sdk" });
  });

  it("ne change ni le mode de permission ni la configuration MCP stricte", () => {
    const options = launch();
    expect(options.permissionMode).toBe("default");
    expect(options.strictMcpConfig).not.toBe(true);
  });
});
