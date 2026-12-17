import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { PROTOCOL_VERSION, type BridgeEvent } from "@open-space/shared/contracts";
import { AGENT_ACTIONS_PROTOCOL_VERSION } from "@open-space/shared/domain";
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
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-org-e2e-")));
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

/** Faux SDK : appelle l'outil `create_task` du serveur MCP en processus, comme le ferait le modèle. */
function callingQuery(results: Array<{ text: string; isError: boolean }>): QueryFn {
  return (params) => {
    const server = params.options?.mcpServers?.open_space_organisation as unknown as
      { instance: { _registeredTools: Record<string, { handler: Handler }> } } | undefined;
    async function* gen() {
      if (server) {
        const result = await server.instance._registeredTools.create_task!.handler(
          { title: "Écrire la doc", agentId: "a2" },
          {},
        );
        results.push({ text: result.content[0]!.text, isError: result.isError === true });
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

describe("actions d'organisation de bout en bout (#212)", () => {
  it("create_task : agent.action diffusé aux onglets v23 seulement, première réponse rendue à l'agent, aucune demande d'autorisation", async () => {
    const results: Array<{ text: string; isError: boolean }> = [];
    await start(results);
    const first = await connect(PROTOCOL_VERSION);
    const second = await connect(AGENT_ACTIONS_PROTOCOL_VERSION);
    const old = await connect(AGENT_ACTIONS_PROTOCOL_VERSION - 1);

    first.ws.send(assign(ORGANISATION));
    await vi.waitFor(() =>
      expect(first.messages.some((m) => m.type === "agent.action")).toBe(true),
    );
    const action = first.messages.find((m) => m.type === "agent.action") as Action;
    expect(action).toMatchObject({
      taskId: "t1",
      attemptId: "att-1",
      agentId: "a1",
      action: { kind: "create_task", title: "Écrire la doc", agentId: "a2" },
    });
    await vi.waitFor(() =>
      expect(second.messages.some((m) => m.type === "agent.action")).toBe(true),
    );
    expect(old.messages.some((m) => m.type === "agent.action")).toBe(false);

    const answer = {
      type: "agent.action_result",
      requestId: action.requestId,
      outcome: {
        status: "done",
        result: { kind: "create_task", taskId: "t9", taskStatus: "todo", officeId: "o1" },
      },
    };
    second.ws.send(JSON.stringify(answer));
    // Réponse du premier onglet, plus lente : ignorée sans erreur.
    first.ws.send(JSON.stringify(answer));
    await vi.waitFor(() =>
      expect(first.messages.some((m) => m.type === "task.completed")).toBe(true),
    );
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ isError: false, text: expect.stringContaining("t9") });
    for (const { messages } of [first, second, old]) {
      expect(messages.some((m) => m.type === "permission.request")).toBe(false);
      expect(messages.some((m) => m.type === "error")).toBe(false);
    }
  });

  it("sans onglet v23 : erreur d'outil claire, l'agent poursuit sa tâche", async () => {
    const results: Array<{ text: string; isError: boolean }> = [];
    await start(results);
    const old = await connect(AGENT_ACTIONS_PROTOCOL_VERSION - 1);
    old.ws.send(assign(ORGANISATION));
    await vi.waitFor(() =>
      expect(old.messages.some((m) => m.type === "task.completed")).toBe(true),
    );
    expect(results).toEqual([{ isError: true, text: expect.stringMatching(/connect/i) }]);
  });

  it("sans contexte d'organisation : aucun serveur d'organisation dans la session", async () => {
    const results: Array<{ text: string; isError: boolean }> = [];
    await start(results);
    const tab = await connect(PROTOCOL_VERSION);
    tab.ws.send(assign());
    await vi.waitFor(() =>
      expect(tab.messages.some((m) => m.type === "task.completed")).toBe(true),
    );
    expect(results).toEqual([]);
    expect(tab.messages.some((m) => m.type === "agent.action")).toBe(false);
  });

  it("contexte hors bornes : error avec taskId, aucune session", async () => {
    const results: Array<{ text: string; isError: boolean }> = [];
    await start(results);
    const tab = await connect(PROTOCOL_VERSION);
    tab.ws.send(assign({ ...ORGANISATION, sourceDepth: 2 }));
    await vi.waitFor(() =>
      expect(tab.messages).toContainEqual(expect.objectContaining({ type: "error", taskId: "t1" })),
    );
    expect(tab.messages.some((m) => m.type === "task.started")).toBe(false);
  });

  it("agent.action_result d'une connexion négociée en v22 : error avec requestId", async () => {
    await start([]);
    const old = await connect(AGENT_ACTIONS_PROTOCOL_VERSION - 1);
    old.ws.send(
      JSON.stringify({
        type: "agent.action_result",
        requestId: "req-1",
        outcome: { status: "refused", code: "invalid_action", message: "x" },
      }),
    );
    await vi.waitFor(() =>
      expect(old.messages).toContainEqual(
        expect.objectContaining({ type: "error", requestId: "req-1" }),
      ),
    );
  });
});
