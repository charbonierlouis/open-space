import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { PROTOCOL_VERSION, type BridgeEvent } from "@open-space/shared/contracts";
import { FORBIDDEN_TOOL_MESSAGE } from "@open-space/shared/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { QueryFn } from "../../infrastructure/claude-sdk/claude-agent-session-launcher";
import { loadConfig } from "../../infrastructure/config/load-config";
import { FakeLogger } from "../../testing/fake-logger";
import type { BridgeServer } from "./bridge-server";
import { createTestBridgeServer } from "./testing/test-bridge-server";

/**
 * Bout en bout (#69) : vraie composition du bridge, vrai WebSocket, SDK simulé. Un agent en lecture
 * seule ne peut ni modifier un fichier ni lancer une commande, même si le client répond
 * « Autoriser » à toute demande de permission.
 */
const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token";

let root: string;
let server: BridgeServer | undefined;
const sockets: WebSocket[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-forbidden-")));
  mkdirSync(path.join(root, "projet"));
});

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
  rmSync(root, { recursive: true, force: true });
});

const success = {
  type: "result",
  subtype: "success",
  is_error: false,
  result: "OK",
  duration_ms: 5,
  num_turns: 1,
  total_cost_usd: 0,
  usage: {
    input_tokens: 0,
    output_tokens: 0,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
  },
};

interface Call {
  name: string;
  input: Record<string, unknown>;
}

/**
 * Faux SDK : reproduit le chemin du vrai moteur pour chaque appel d'outil (hook `PreToolUse`, puis
 * `canUseTool` sur `ask`) ; consigne les outils réellement exécutés.
 */
function toolCallingQuery(calls: Call[], executed: string[], seen: Options[]): QueryFn {
  return (params) => {
    const options = params.options!;
    seen.push(options);
    async function* gen() {
      let n = 0;
      for (const call of calls) {
        const id = `u${n++}`;
        yield {
          type: "assistant",
          message: { content: [{ type: "tool_use", id, name: call.name, input: call.input }] },
        } as unknown as SDKMessage;
        let verdict: { allowed: boolean; message?: string } = { allowed: true };
        const hook = options.hooks!.PreToolUse![0]!.hooks[0]!;
        const out = (await hook(
          {
            hook_event_name: "PreToolUse",
            tool_name: call.name,
            tool_input: call.input,
            tool_use_id: id,
          } as never,
          id,
          { signal: options.abortController!.signal },
        )) as {
          hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string };
        };
        const decision = out.hookSpecificOutput?.permissionDecision;
        if (decision === "deny") {
          verdict = { allowed: false, message: out.hookSpecificOutput?.permissionDecisionReason };
        } else if (decision === "ask" || !options.allowedTools?.includes(call.name)) {
          const result = await options.canUseTool!(call.name, call.input, {
            signal: options.abortController!.signal,
            toolUseID: id,
            requestId: `sdk-${id}`,
          });
          verdict =
            result?.behavior === "deny"
              ? { allowed: false, message: result.message }
              : { allowed: result?.behavior === "allow" };
        }
        if (verdict.allowed) executed.push(call.name);
        yield {
          type: "user",
          message: {
            content: [
              {
                type: "tool_result",
                tool_use_id: id,
                is_error: !verdict.allowed,
                content: verdict.allowed ? "fait" : verdict.message,
              },
            ],
          },
        } as unknown as SDKMessage;
      }
      yield success as unknown as SDKMessage;
    }
    return Object.assign(gen(), { close: () => {} }) as unknown as Query;
  };
}

function agentOf(extra: Record<string, unknown>) {
  return {
    id: "a1",
    name: "Ada",
    systemPrompt: "",
    allowedTools: ["Read", "Glob", "Grep", "LS"],
    toolApproval: "ask_always",
    model: "",
    ...extra,
  };
}

const assign = (agent: Record<string, unknown>) =>
  JSON.stringify({
    type: "task.assign",
    taskId: "t1",
    attemptId: "att-1",
    agent,
    workingDirectory: "projet",
    prompt: "go",
  });

/** Client WebSocket qui répond « Autoriser » à TOUTE demande de permission. */
async function connectAlwaysAllow(port: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin: ORIGIN });
  sockets.push(ws);
  const messages: BridgeEvent[] = [];
  ws.on("message", (data) => {
    const event = JSON.parse(data.toString()) as BridgeEvent;
    messages.push(event);
    if (event.type === "permission.request") {
      ws.send(
        JSON.stringify({ type: "permission.response", requestId: event.requestId, allow: true }),
      );
    }
  });
  await new Promise<void>((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  ws.send(JSON.stringify({ type: "app.hello", protocolVersion: PROTOCOL_VERSION, token: TOKEN }));
  await vi.waitFor(() => expect(messages[0]).toMatchObject({ type: "bridge.hello" }));
  return { ws, messages };
}

async function run(agent: Record<string, unknown>, calls: Call[]) {
  const executed: string[] = [];
  const seen: Options[] = [];
  const logger = new FakeLogger();
  server = await createTestBridgeServer(
    { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root },
    { queryFn: toolCallingQuery(calls, executed, seen), log: () => {}, logger },
  );
  const client = await connectAlwaysAllow(server.port);
  client.ws.send(assign(agent));
  await vi.waitFor(() => expect(client.messages.map((e) => e.type)).toContain("task.completed"));
  return { ...client, executed, seen, logs: logger.infos };
}

const ofType = <T extends BridgeEvent["type"]>(messages: BridgeEvent[], type: T) =>
  messages.filter((e): e is Extract<BridgeEvent, { type: T }> => e.type === type);

describe("agent en lecture seule : capacités non cochées interdites (#69)", () => {
  it("ne peut ni modifier un fichier ni lancer une commande, même avec « Autoriser »", async () => {
    const r = await run(agentOf({ requestableTools: [] }), [
      { name: "Write", input: { file_path: "a.txt", content: "x" } },
      { name: "Bash", input: { command: "echo SECRET-VALUE" } },
    ]);
    expect(r.executed).toEqual([]);
    expect(ofType(r.messages, "permission.request")).toEqual([]);
    expect(
      r.messages.some((e) => e.type === "agent.status" && e.activity === "waiting_permission"),
    ).toBe(false);
    expect(ofType(r.messages, "agent.tool_result")).toEqual([
      expect.objectContaining({ toolUseId: "u0", isError: true, content: FORBIDDEN_TOOL_MESSAGE }),
      expect.objectContaining({ toolUseId: "u1", isError: true, content: FORBIDDEN_TOOL_MESSAGE }),
    ]);
    expect(ofType(r.messages, "agent.tool_use").map((e) => e.tool)).toEqual(["Write", "Bash"]);
    // Le journal local nomme l'agent et l'outil, jamais l'entrée.
    const refusals = r.logs.filter((line) => line.includes("outil interdit"));
    expect(refusals).toHaveLength(2);
    expect(refusals[0]).toContain("a1");
    expect(refusals[0]).toContain("Write");
    expect(refusals[1]).toContain("Bash");
    expect(refusals.join("\n")).not.toContain("SECRET-VALUE");
  });

  it("l'option `tools` du SDK ne présente que les outils permis", async () => {
    const r = await run(agentOf({ requestableTools: [] }), []);
    expect(r.seen[0]!.tools).toEqual(expect.arrayContaining(["Read", "Glob", "Grep", "LS"]));
    expect(r.seen[0]!.tools).not.toContain("Write");
    expect(r.seen[0]!.tools).not.toContain("Bash");
  });

  it("un outil coché « vous demande avant » passe toujours par permission.request", async () => {
    const r = await run(agentOf({ requestableTools: ["Bash"] }), [
      { name: "Bash", input: { command: "ls" } },
      { name: "Write", input: { file_path: "a.txt", content: "x" } },
    ]);
    expect(ofType(r.messages, "permission.request")).toEqual([
      expect.objectContaining({ tool: "Bash", taskId: "t1" }),
    ]);
    expect(r.executed).toEqual(["Bash"]);
    expect(ofType(r.messages, "agent.tool_result")[1]).toMatchObject({
      isError: true,
      content: FORBIDDEN_TOOL_MESSAGE,
    });
  });

  it("sans liste (agent d'avant la v18) : comportement inchangé, la demande est émise", async () => {
    const r = await run(agentOf({}), [{ name: "Bash", input: { command: "ls" } }]);
    expect(ofType(r.messages, "permission.request")).toHaveLength(1);
    expect(r.seen[0]).not.toHaveProperty("tools");
  });

  it("liste invalide : error avec taskId, aucune session", async () => {
    server = await createTestBridgeServer(
      { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root },
      { queryFn: toolCallingQuery([], [], []), log: () => {} },
    );
    const client = await connectAlwaysAllow(server.port);
    client.ws.send(assign(agentOf({ requestableTools: ["Bash", "Bash"] })));
    await vi.waitFor(() =>
      expect(client.messages).toContainEqual(
        expect.objectContaining({ type: "error", taskId: "t1" }),
      ),
    );
    expect(client.messages.map((e) => e.type)).not.toContain("task.started");
  });
});
