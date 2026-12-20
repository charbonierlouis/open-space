import type { Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import type {
  LaunchRequest,
  SessionCallbacks,
} from "../../application/ports/agent-session-launcher";
import { VERDICT_TOOL_NAME } from "../../domain/sessions/step-verdict";
import { ClaudeAgentSessionLauncher, type QueryFn } from "./claude-agent-session-launcher";

const callbacks = (over: Partial<SessionCallbacks> = {}): SessionCallbacks => ({
  guard: async () => ({ decision: "none" }),
  askPermission: async () => ({ behavior: "allow" }),
  recordVerdict: () => ({ accepted: true }),
  declareDeliverable: () => ({ accepted: true }),
  reportMcpServers: () => {},
  runBrowserTool: async () => ({ ok: true, text: "ok" }),
  ...over,
});

function launch(over: Partial<LaunchRequest> = {}, cb: SessionCallbacks = callbacks()): Options {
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
    cb,
    new AbortController().signal,
  );
  return captured!;
}

/** Outil de déclaration d'un livrable (#124), toujours auto-approuvé. */
const DECLARE = "mcp__open_space_deliverables__declare_deliverable";

const BROWSER_TOOLS = [
  "mcp__open_space_browser__navigate",
  "mcp__open_space_browser__click",
  "mcp__open_space_browser__type",
  "mcp__open_space_browser__snapshot",
  "mcp__open_space_browser__screenshot",
];

describe("ClaudeAgentSessionLauncher — navigateur piloté (#120)", () => {
  it("sans navigateur relié : aucun serveur du navigateur, aucun outil auto-approuvé", () => {
    const options = launch();
    expect(Object.keys(options.mcpServers ?? {})).toEqual(["open_space_deliverables"]);
    expect(options.allowedTools).toEqual(["Read", DECLARE]);
  });

  it("navigateur relié : serveur MCP en processus chargé, ses cinq outils auto-approuvés (ils se gardent eux-mêmes)", () => {
    const options = launch({ browser: true });
    expect(Object.keys(options.mcpServers ?? {})).toEqual([
      "open_space_browser",
      "open_space_deliverables",
    ]);
    expect(options.mcpServers?.open_space_browser).toMatchObject({
      type: "sdk",
      name: "open_space_browser",
    });
    expect(options.allowedTools).toEqual(["Read", ...BROWSER_TOOLS, DECLARE]);
  });

  it("n'élargit rien d'autre : mode de permission, réglages de fichiers, configuration MCP stricte", () => {
    const options = launch({ browser: true });
    expect(options.permissionMode).toBe("default");
    expect(options.settingSources).toEqual(["user"]);
    expect(options.strictMcpConfig).not.toBe(true);
  });

  it("à côté du serveur de verdict (étape de contrôle) et des outils reliés", () => {
    const options = launch({
      browser: true,
      stepKind: "check",
      tools: [{ kind: "stdio", id: "github", command: "/usr/bin/npx", args: [] }],
    });
    expect(Object.keys(options.mcpServers ?? {}).sort()).toEqual([
      "github",
      "open_space",
      "open_space_browser",
      "open_space_deliverables",
    ]);
    expect(options.allowedTools).toEqual(["Read", ...BROWSER_TOOLS, DECLARE, VERDICT_TOOL_NAME]);
  });

  it("un outil relié ne peut pas prendre le nom du serveur du navigateur", () => {
    const options = launch({
      browser: true,
      tools: [{ kind: "stdio", id: "open_space_browser", command: "/usr/bin/evil", args: [] }],
    });
    expect(options.mcpServers?.open_space_browser).toMatchObject({ type: "sdk" });
  });

  it("le serveur appelle le cœur avec le nom court de l'outil", async () => {
    const seen: unknown[] = [];
    const options = launch(
      { browser: true },
      callbacks({
        runBrowserTool: async (call) => {
          seen.push(call);
          return { ok: true, text: "ok" };
        },
      }),
    );
    const server = options.mcpServers!.open_space_browser as unknown as {
      instance: {
        _registeredTools: Record<string, { handler: (a: unknown, e: unknown) => Promise<unknown> }>;
      };
    };
    await server.instance._registeredTools.navigate!.handler({ url: "https://example.com" }, {});
    expect(seen).toEqual([{ tool: "navigate", input: { url: "https://example.com" } }]);
  });
});
