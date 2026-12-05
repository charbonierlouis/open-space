import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { PROTOCOL_VERSION, type BridgeEvent } from "@open-space/shared/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { QueryFn } from "../../infrastructure/claude-sdk/claude-agent-session-launcher";
import { loadConfig } from "../../infrastructure/config/load-config";
import type { BridgeServer } from "./bridge-server";
import { createTestBridgeServer } from "./testing/test-bridge-server";

// Crochets destinés à une coque (application de bureau, #79) : nombre de pages reliées et session
// Claude expirée, remontés par la racine de composition.

const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token";

let root: string;
let server: BridgeServer | undefined;
const sockets: WebSocket[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-shell-")));
  mkdirSync(path.join(root, "projet"));
});

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
  rmSync(root, { recursive: true, force: true });
});

const config = () => ({ ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root });

function connect(port: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin: ORIGIN });
  sockets.push(ws);
  const messages: BridgeEvent[] = [];
  ws.on("message", (data) => messages.push(JSON.parse(data.toString()) as BridgeEvent));
  const opened = new Promise<void>((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  const closed = new Promise<void>((resolve) => ws.once("close", () => resolve()));
  return { ws, messages, opened, closed };
}

const hello = JSON.stringify({
  type: "app.hello",
  protocolVersion: PROTOCOL_VERSION,
  token: TOKEN,
});

describe("onLinkedConnectionsChange", () => {
  it("annonce le nombre de pages reliées à chaque liaison et fermeture", async () => {
    const counts: number[] = [];
    server = await createTestBridgeServer(config(), {
      onLinkedConnectionsChange: (count) => counts.push(count),
    });
    const a = connect(server.port);
    await a.opened;
    a.ws.send(hello);
    await vi.waitFor(() => expect(counts).toEqual([1]));
    const b = connect(server.port);
    await b.opened;
    b.ws.send(hello);
    await vi.waitFor(() => expect(counts).toEqual([1, 2]));
    a.ws.close();
    await a.closed;
    await vi.waitFor(() => expect(counts).toEqual([1, 2, 1]));
  });

  it("une connexion jamais authentifiée n'est pas comptée", async () => {
    const counts: number[] = [];
    server = await createTestBridgeServer(config(), {
      onLinkedConnectionsChange: (count) => counts.push(count),
    });
    const a = connect(server.port);
    await a.opened;
    a.ws.close();
    await a.closed;
    expect(counts).toEqual([]);
  });
});

describe("onAuthenticationExpired", () => {
  const expired: QueryFn = () => {
    async function* gen() {
      yield {
        type: "assistant",
        error: "authentication_failed",
        message: { content: [{ type: "text", text: "Please run /login" }] },
      } as unknown as SDKMessage;
    }
    return Object.assign(gen(), { close: () => {} }) as unknown as Query;
  };

  it("est appelée quand le SDK signale une authentification échouée pendant une tâche", async () => {
    const onAuthenticationExpired = vi.fn();
    server = await createTestBridgeServer(config(), { queryFn: expired, onAuthenticationExpired });
    const c = connect(server.port);
    await c.opened;
    c.ws.send(hello);
    await vi.waitFor(() => expect(c.messages).toHaveLength(2));
    c.ws.send(
      JSON.stringify({
        type: "task.assign",
        taskId: "t1",
        attemptId: "att-1",
        agent: {
          id: "a1",
          name: "Ada",
          systemPrompt: "x",
          allowedTools: ["Read"],
          toolApproval: "ask_always",
          model: "",
        },
        workingDirectory: "projet",
        prompt: "go",
      }),
    );
    await vi.waitFor(() => expect(onAuthenticationExpired).toHaveBeenCalledTimes(1));
  });
});
