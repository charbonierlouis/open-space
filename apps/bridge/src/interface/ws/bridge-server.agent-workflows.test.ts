import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { PROTOCOL_VERSION, type BridgeEvent } from "@open-space/shared/contracts";
import {
  AGENT_ACTIONS_PROTOCOL_VERSION,
  AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION,
} from "@open-space/shared/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { QueryFn } from "../../infrastructure/claude-sdk/claude-agent-session-launcher";
import { loadConfig } from "../../infrastructure/config/load-config";
import type { BridgeServer } from "./bridge-server";
import { createTestBridgeServer } from "./testing/test-bridge-server";

/**
 * Parcours bout en bout des actions d'organisation (#212) : `task.assign` avec contexte → l'agent
 * (SDK simulé) appelle `create_task` → `agent.action` diffusé aux onglets v23 → `agent.action_result`
 * → résultat rendu à l'agent, sans aucune `permission.request`.
 */
const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token";

let root: string;
let server: BridgeServer | undefined;
const sockets: WebSocket[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-wf-e2e-")));
  mkdirSync(path.join(root, "projet"));
});

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
  rmSync(root, { recursive: true, force: true });
});

const usage = {
  input_tokens: 1,
  output_tokens: 2,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
};

type Handler = (
  args: unknown,
  extra: unknown,
) => Promise<{ content: Array<{ text: string }>; isError?: boolean }>;

/** Faux SDK : appelle `create_workflow` puis `start_workflow` du serveur MCP en processus, comme le ferait le modèle. */
function callingQuery(results: Array<{ text: string; isError: boolean }>): QueryFn {
  const draft = {
    name: "Rédaction",
    startStepId: "s1",
    steps: [
      {
        id: "s1",
        type: "work",
        title: "Écrire",
        instructions: "Écris",
        agentId: "a2",
        next: { kind: "end" },
      },
    ],
  };
  return (params) => {
    const server = params.options?.mcpServers?.open_space_organisation as unknown as
      { instance: { _registeredTools: Record<string, { handler: Handler }> } } | undefined;
    async function* gen() {
      if (server) {
        const tools = server.instance._registeredTools;
        const created = await tools.create_workflow!.handler(draft, {});
        results.push({ text: created.content[0]!.text, isError: created.isError === true });
        const started = await tools.start_workflow!.handler({ workflowId: "w9", taskId: "t9" }, {});
        results.push({ text: started.content[0]!.text, isError: started.isError === true });
      }
      yield {
        type: "result",
        subtype: "success",
        is_error: false,
        result: "fini",
        duration_ms: 5,
        num_turns: 1,
        total_cost_usd: 0.001,
        usage,
      } as unknown as SDKMessage;
    }
    return Object.assign(gen(), { close: () => {} }) as unknown as Query;
  };
}

async function connect(protocolVersion: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${server!.port}`, { origin: ORIGIN });
  sockets.push(ws);
  const messages: BridgeEvent[] = [];
  ws.on("message", (data) => messages.push(JSON.parse(data.toString()) as BridgeEvent));
  await new Promise<void>((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  ws.send(JSON.stringify({ type: "app.hello", protocolVersion, token: TOKEN }));
  await vi.waitFor(() => expect(messages.some((m) => m.type === "bridge.hello")).toBe(true));
  messages.length = 0;
  return { ws, messages };
}

const ORGANISATION = {
  offices: [{ officeId: "o1", name: "Ingénierie" }],
  team: [
    { agentId: "a1", name: "Ada", role: "", officeId: "o1" },
    { agentId: "a2", name: "Bob", role: "Dév", officeId: "o1" },
  ],
  sourceDepth: 0,
  remainingTaskCreations: 5,
  workflows: {
    catalog: [],
    truncated: false,
    remainingWorkflowCreations: 2,
    remainingWorkflowStarts: 5,
  },
};
const assign = (organisation?: unknown) =>
  JSON.stringify({
    type: "task.assign",
    taskId: "t1",
    attemptId: "att-1",
    agent: {
      id: "a1",
      name: "Ada",
      systemPrompt: "x",
      allowedTools: [],
      toolApproval: "ask_always",
      model: "",
    },
    workingDirectory: "projet",
    prompt: "go",
    ...(organisation === undefined ? {} : { organisation }),
  });

const start = async (results: Array<{ text: string; isError: boolean }>) => {
  server = await createTestBridgeServer(
    { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root },
    { queryFn: callingQuery(results), log: () => {} },
  );
};

type Action = Extract<BridgeEvent, { type: "agent.action" }>;
const actionOf = (tab: { messages: BridgeEvent[] }, kind: string) =>
  tab.messages.find((m) => m.type === "agent.action" && m.action.kind === kind) as
    Action | undefined;
const answer = (requestId: string, result: unknown) =>
  JSON.stringify({
    type: "agent.action_result",
    requestId,
    outcome: { status: "done", result },
  });

describe("workflows d'un agent de bout en bout (#213)", () => {
  it("create_workflow puis start_workflow : diffusés aux onglets v24 seulement, résultats rendus à l'agent, aucune demande d'autorisation", async () => {
    const results: Array<{ text: string; isError: boolean }> = [];
    await start(results);
    const first = await connect(PROTOCOL_VERSION);
    const second = await connect(AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION);
    const old = await connect(AGENT_ACTIONS_PROTOCOL_VERSION);

    first.ws.send(assign(ORGANISATION));
    await vi.waitFor(() => expect(actionOf(first, "create_workflow")).toBeDefined());
    const creation = actionOf(first, "create_workflow")!;
    expect(creation.action).toMatchObject({ kind: "create_workflow", name: "Rédaction" });
    await vi.waitFor(() => expect(actionOf(second, "create_workflow")).toBeDefined());
    first.ws.send(answer(creation.requestId, { kind: "create_workflow", workflowId: "w9" }));

    await vi.waitFor(() => expect(actionOf(first, "start_workflow")).toBeDefined());
    const launch = actionOf(first, "start_workflow")!;
    expect(launch.action).toEqual({ kind: "start_workflow", workflowId: "w9", taskId: "t9" });
    second.ws.send(
      answer(launch.requestId, {
        kind: "start_workflow",
        runId: "r1",
        workflowId: "w9",
        agentId: "a2",
        taskId: "t9",
      }),
    );
    await vi.waitFor(() =>
      expect(first.messages.some((m) => m.type === "task.completed")).toBe(true),
    );
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({ isError: false, text: expect.stringContaining("w9") });
    expect(results[1]).toMatchObject({ isError: false, text: expect.stringContaining("r1") });
    expect(old.messages.some((m) => m.type === "agent.action")).toBe(false);
    for (const { messages } of [first, second, old]) {
      expect(messages.some((m) => m.type === "permission.request")).toBe(false);
      expect(messages.some((m) => m.type === "error")).toBe(false);
    }
  });

  it("sans onglet v24 : erreur d'outil claire immédiate, l'agent poursuit sa tâche", async () => {
    const results: Array<{ text: string; isError: boolean }> = [];
    await start(results);
    const old = await connect(AGENT_ACTIONS_PROTOCOL_VERSION);
    old.ws.send(assign(ORGANISATION));
    await vi.waitFor(() =>
      expect(old.messages.some((m) => m.type === "task.completed")).toBe(true),
    );
    expect(results.every((r) => r.isError && /connect/i.test(r.text))).toBe(true);
    expect(old.messages.some((m) => m.type === "agent.action")).toBe(false);
  });

  it("sans workflows dans le contexte : seuls list_team et create_task existent", async () => {
    const results: Array<{ text: string; isError: boolean }> = [];
    let tools: string[] = [];
    server = await createTestBridgeServer(
      { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root },
      {
        queryFn: (params) => {
          const mcp = params.options?.mcpServers?.open_space_organisation as unknown as
            { instance: { _registeredTools: Record<string, unknown> } } | undefined;
          tools = Object.keys(mcp?.instance._registeredTools ?? {});
          return callingQuery(results)({
            ...params,
            options: { ...params.options, mcpServers: {} },
          });
        },
        log: () => {},
      },
    );
    const tab = await connect(PROTOCOL_VERSION);
    const tasksOnly = { ...ORGANISATION, workflows: undefined };
    tab.ws.send(assign(tasksOnly));
    await vi.waitFor(() =>
      expect(tab.messages.some((m) => m.type === "task.completed")).toBe(true),
    );
    expect(tools).toEqual(["list_team", "create_task"]);
  });

  it("agent.action_result d'une connexion v23 à une action v24 : error avec requestId, la demande reste en attente", async () => {
    const results: Array<{ text: string; isError: boolean }> = [];
    await start(results);
    const current = await connect(PROTOCOL_VERSION);
    const old = await connect(AGENT_ACTIONS_PROTOCOL_VERSION);
    current.ws.send(assign(ORGANISATION));
    await vi.waitFor(() => expect(actionOf(current, "create_workflow")).toBeDefined());
    const creation = actionOf(current, "create_workflow")!;
    old.ws.send(answer(creation.requestId, { kind: "create_workflow", workflowId: "w9" }));
    await vi.waitFor(() =>
      expect(old.messages).toContainEqual(
        expect.objectContaining({ type: "error", requestId: creation.requestId }),
      ),
    );
    expect(results).toHaveLength(0);
  });
});
