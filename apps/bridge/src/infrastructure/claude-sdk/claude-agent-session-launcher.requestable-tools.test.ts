import type { Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { FORBIDDEN_TOOL_MESSAGE } from "@open-space/shared/domain";
import { describe, expect, it, vi } from "vitest";
import type {
  LaunchRequest,
  LaunchTool,
  SessionCallbacks,
} from "../../application/ports/agent-session-launcher";
import { ClaudeAgentSessionLauncher, type QueryFn } from "./claude-agent-session-launcher";

const callbacks = (over: Partial<SessionCallbacks> = {}): SessionCallbacks => ({
  guard: async () => ({ decision: "none" }),
  askPermission: async () => ({ behavior: "allow" }),
  recordVerdict: () => ({ accepted: true }),
  declareDeliverable: () => ({ accepted: true }),
  reportMcpServers: () => {},
  runBrowserTool: async () => ({ ok: false, message: "" }),
  ...over,
});

function fakeQuery() {
  const calls: Array<{ prompt: string; options?: Options }> = [];
  const queryFn: QueryFn = (params) => {
    calls.push(params);
    async function* gen() {
      yield { type: "system", subtype: "init" } as unknown as SDKMessage;
    }
    return Object.assign(gen(), {
      close: () => {},
      mcpServerStatus: async () => [],
    }) as unknown as Query;
  };
  return { queryFn, calls };
}

const STDIO: LaunchTool = { kind: "stdio", id: "github", command: "/usr/bin/npx", args: [] };
const PLUGIN: LaunchTool = { kind: "plugin", id: "p", path: "/p" };

function request(spec: Record<string, unknown> = {}, over: Partial<LaunchRequest> = {}) {
  return {
    spec: {
      agentId: "a1",
      systemPrompt: "",
      model: "",
      allowedTools: ["Read"],
      toolApproval: "ask_always",
      workingDirectory: "projet",
      ...spec,
    },
    prompt: "go",
    stepKind: "work",
    cwd: "/ws/projet",
    tools: [],
    unavailableTools: [],
    browser: false,
    ...over,
  } as LaunchRequest;
}

async function optionsOf(req: LaunchRequest, cb = callbacks()): Promise<Options> {
  const { queryFn, calls } = fakeQuery();
  const stream = new ClaudeAgentSessionLauncher(queryFn, { statusRetryDelayMs: 0 }).launch(
    req,
    cb,
    new AbortController().signal,
  );
  for await (const _ of stream) void _;
  return calls[0]!.options!;
}

/** Outils de fonctionnement présentés à tout agent (#290 : tous les connecteurs pour tous). */
const OPERATING = ["ToolSearch", "TodoWrite", "ListMcpResourcesTool", "ReadMcpResourceTool"];

describe("option `tools` du SDK : outils intégrés présentés au modèle (#69)", () => {
  it("liste absente : rien n'est passé (outils par défaut, comme avant la v18)", async () => {
    expect(await optionsOf(request())).not.toHaveProperty("tools");
  });

  it("liste vide : seuls les outils auto-approuvés et ceux de fonctionnement", async () => {
    const options = await optionsOf(request({ requestableTools: [] }));
    expect(options.tools).toEqual(["Read", ...OPERATING]);
  });

  it("ajoute les outils que l'agent peut demander", async () => {
    const options = await optionsOf(request({ requestableTools: ["Bash"] }));
    expect(options.tools).toEqual(["Read", "Bash", ...OPERATING]);
  });

  it("en auto_read_only, la lecture seule est présentée", async () => {
    const options = await optionsOf(
      request({ allowedTools: [], toolApproval: "auto_read_only", requestableTools: [] }),
    );
    expect(options.tools).toEqual(expect.arrayContaining(["Read", "Glob", "Grep", "LS"]));
    expect(options.tools).not.toContain("Bash");
  });

  it("tout agent a les ressources MCP des connecteurs Claude Code (#290) ; un plugin ajoute Skill", async () => {
    const none = await optionsOf(request({ requestableTools: [] }));
    expect(none.tools).toEqual(
      expect.arrayContaining(["ListMcpResourcesTool", "ReadMcpResourceTool"]),
    );
    expect(none.tools).not.toContain("Skill");
    const plugin = await optionsOf(request({ requestableTools: [] }, { tools: [PLUGIN] }));
    expect(plugin.tools).toContain("Skill");
    expect(plugin.tools).toContain("ListMcpResourcesTool");
  });

  it("ne retire aucun outil MCP : serveurs et allowedTools restent inchangés", async () => {
    const options = await optionsOf(request({ requestableTools: [] }, { tools: [STDIO] }));
    expect(Object.keys(options.mcpServers ?? {})).toContain("github");
    expect(options.allowedTools).toContain("mcp__open_space_deliverables__declare_deliverable");
  });
});

describe("canUseTool : refus aussi ici, défense en profondeur (#69)", () => {
  it("un outil interdit est refusé sans jamais interroger l'utilisateur", async () => {
    const askPermission = vi.fn(async () => ({ behavior: "allow" as const }));
    const options = await optionsOf(
      request({ requestableTools: [] }),
      callbacks({
        askPermission,
        guard: async () => ({ decision: "deny", reason: FORBIDDEN_TOOL_MESSAGE }),
      }),
    );
    const result = await options.canUseTool!("Write", { file_path: "a" }, {
      signal: new AbortController().signal,
      toolUseID: "u1",
      requestId: "r",
    } as never);
    expect(result).toEqual({ behavior: "deny", message: FORBIDDEN_TOOL_MESSAGE });
    expect(askPermission).not.toHaveBeenCalled();
  });

  it("un outil que la garde laisse en `ask` passe toujours par la demande", async () => {
    const askPermission = vi.fn(async () => ({ behavior: "allow" as const }));
    const options = await optionsOf(
      request({ requestableTools: ["Bash"] }),
      callbacks({ askPermission, guard: async () => ({ decision: "ask" }) }),
    );
    const result = await options.canUseTool!("Bash", { command: "ls" }, {
      signal: new AbortController().signal,
      toolUseID: "u1",
      requestId: "r",
    } as never);
    expect(result).toEqual({ behavior: "allow", updatedInput: { command: "ls" } });
    expect(askPermission).toHaveBeenCalledTimes(1);
  });
});
