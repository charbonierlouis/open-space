import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { PROTOCOL_VERSION } from "@open-space/shared/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { QueryFn } from "../../infrastructure/claude-sdk/claude-agent-session-launcher";
import { loadConfig } from "../../infrastructure/config/load-config";
import type { BridgeServer } from "./bridge-server";
import { createTestBridgeServer } from "./testing/test-bridge-server";

/**
 * Consignes de bureau (#445) : le site les place en tête de `agent.systemPrompt` ; le bridge (non
 * modifié) doit accepter ce texte très long et le remettre entier au SDK.
 */
const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token";

let root: string;
let server: BridgeServer | undefined;
let socket: WebSocket | undefined;

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-srv-")));
  mkdirSync(path.join(root, "projet"));
});

afterEach(async () => {
  socket?.terminate();
  await server?.close();
  server = undefined;
  rmSync(root, { recursive: true, force: true });
});

describe("task.assign : consignes du bureau très longues (#445)", () => {
  it("20 000 caractères propres et 20 consignes de 500 arrivent entiers au SDK", async () => {
    const calls: { prompt: unknown; options?: Options }[] = [];
    const queryFn: QueryFn = (params) => {
      calls.push(params);
      async function* gen(): AsyncGenerator<SDKMessage> {}
      return Object.assign(gen(), { close: () => {} }) as unknown as Query;
    };
    server = await createTestBridgeServer(
      { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root },
      { queryFn, log: () => {} },
    );
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}`, { origin: ORIGIN });
    socket = ws;
    const received: string[] = [];
    ws.on("message", (data) => received.push(data.toString()));
    await new Promise<void>((resolve, reject) => {
      ws.once("open", resolve);
      ws.once("error", reject);
    });
    ws.send(JSON.stringify({ type: "app.hello", protocolVersion: PROTOCOL_VERSION, token: TOKEN }));
    await vi.waitFor(() => expect(received).toHaveLength(3));

    const rules = Array.from({ length: 20 }, (_, i) => `${i + 1}. ${"é".repeat(500)}`);
    const systemPrompt = `${rules.join("\n")}\n\n${"à".repeat(19_997)}FIN`;
    ws.send(
      JSON.stringify({
        type: "task.assign",
        taskId: "t1",
        attemptId: "att-1",
        agent: {
          id: "a1",
          name: "Ada",
          systemPrompt,
          allowedTools: ["Read"],
          toolApproval: "ask_always",
          model: "",
        },
        workingDirectory: "projet",
        prompt: "go",
      }),
    );

    await vi.waitFor(() => expect(calls).toHaveLength(1));
    // Le bridge peut ajouter ses propres mentions après ce texte, jamais le couper ni le précéder.
    const sent = calls[0]?.options?.systemPrompt as { append?: string };
    expect(sent).toMatchObject({ type: "preset", preset: "claude_code" });
    expect(sent.append?.slice(0, systemPrompt.length)).toBe(systemPrompt);
    expect(sent.append?.slice(systemPrompt.length)).toMatch(/^(\n\n|$)/);
  });
});
