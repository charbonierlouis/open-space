import type { Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { SILENT_ORGANISATION_TOOLS, silentOrganisationTools } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import type {
  LaunchRequest,
  SessionCallbacks,
} from "../../application/ports/agent-session-launcher";
import { ClaudeAgentSessionLauncher, type QueryFn } from "./claude-agent-session-launcher";

const base: SessionCallbacks = {
  guard: async () => ({ decision: "none" }),
  askPermission: async () => ({ behavior: "allow" }),
  recordVerdict: () => ({ accepted: true }),
  declareDeliverable: () => ({ accepted: true }),
  reportMcpServers: () => {},
  runBrowserTool: async () => ({ ok: true, text: "ok" }),
};
const organisation: SessionCallbacks["organisation"] = {
  listTeam: () => ({ ok: true, text: "équipe" }),
  createTask: async () => ({ ok: true, text: "créée" }),
};
const withWorkflows: SessionCallbacks["organisation"] = {
  ...organisation,
  workflows: {
    listWorkflows: () => ({ ok: true, text: "workflows" }),
    createWorkflow: async () => ({ ok: true, text: "créé" }),
    startWorkflow: async () => ({ ok: true, text: "lancé" }),
  },
} as SessionCallbacks["organisation"];

function launch(
  over: Partial<LaunchRequest> = {},
  withOrganisation = true,
  context: SessionCallbacks["organisation"] = organisation,
): Options {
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
    withOrganisation ? { ...base, organisation: context } : base,
    new AbortController().signal,
  );
  return captured!;
}

describe("ClaudeAgentSessionLauncher — outils d'organisation (#212)", () => {
  it("les noms complets des outils sont mcp__open_space_organisation__<outil> (tâches et workflows)", () => {
    expect([...SILENT_ORGANISATION_TOOLS]).toEqual([
      "mcp__open_space_organisation__list_team",
      "mcp__open_space_organisation__create_task",
      "mcp__open_space_organisation__list_workflows",
      "mcp__open_space_organisation__create_workflow",
      "mcp__open_space_organisation__start_workflow",
    ]);
  });

  it("avec le contexte sans workflows : serveur chargé, seuls list_team et create_task autorisés", () => {
    const options = launch();
    expect(options.mcpServers?.open_space_organisation).toMatchObject({
      type: "sdk",
      name: "open_space_organisation",
    });
    expect(options.allowedTools).toEqual(
      expect.arrayContaining(silentOrganisationTools({ workflows: false })),
    );
    for (const tool of silentOrganisationTools({ workflows: true }).slice(2)) {
      expect(options.allowedTools).not.toContain(tool);
    }
  });

  it("avec les workflows : les cinq outils sont auto-approuvés", () => {
    const options = launch({}, true, withWorkflows);
    expect(options.allowedTools).toEqual(expect.arrayContaining([...SILENT_ORGANISATION_TOOLS]));
  });

  it("sans contexte : aucun serveur, aucun outil d'organisation autorisé", () => {
    const options = launch({}, false);
    expect(options.mcpServers?.open_space_organisation).toBeUndefined();
    for (const tool of SILENT_ORGANISATION_TOOLS) expect(options.allowedTools).not.toContain(tool);
  });

  it("un outil relié ne peut pas prendre le nom réservé, avec ou sans contexte", () => {
    const tools = [
      { kind: "stdio" as const, id: "open_space_organisation", command: "/usr/bin/x", args: [] },
    ];
    expect(launch({ tools }).mcpServers?.open_space_organisation).toMatchObject({ type: "sdk" });
    expect(launch({ tools }, false).mcpServers?.open_space_organisation).toBeUndefined();
  });

  it("n'altère ni le mode de permission ni la configuration MCP stricte", () => {
    const options = launch();
    expect(options.permissionMode).toBe("default");
    expect(options.strictMcpConfig).not.toBe(true);
  });
});
