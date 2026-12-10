// Utilisation de Claude (#15) via WebSocket, avec la vraie racine de composition : rejeu à la
// connexion, diffusion aux seules versions ≥ 14, coupure par la limite (`usage_limit`).
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import {
  CLAUDE_USAGE_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  type BridgeEvent,
} from "@open-space/shared/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { QueryFn } from "../../infrastructure/claude-sdk/claude-agent-session-launcher";
import { loadConfig } from "../../infrastructure/config/load-config";
import type { BridgeServer } from "./bridge-server";
import { createTestBridgeServer } from "./testing/test-bridge-server";

const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token";
const OLD_VERSION = CLAUDE_USAGE_PROTOCOL_VERSION - 1;

let root: string;
let server: BridgeServer | undefined;
const sockets: WebSocket[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-usage-")));
  mkdirSync(path.join(root, "projet"));
});

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
  rmSync(root, { recursive: true, force: true });
});

function fakeQuery(messages: unknown[]): QueryFn {
  return () => {
    async function* gen() {
      for (const m of messages) yield m as SDKMessage;
    }
    return Object.assign(gen(), { close: () => {} }) as unknown as Query;
  };
}

/** Réellement coupé par la limite : événement, message assistant en erreur, puis résultat en erreur. */
const limited = [
  {
    type: "rate_limit_event",
    rate_limit_info: {
      status: "rejected",
      rateLimitType: "five_hour",
      utilization: 1.02,
      resetsAt: Math.floor(Date.now() / 1000) + 3600,
    },
  },
  {
    type: "assistant",
    parent_tool_use_id: null,
    error: "rate_limit",
    message: { content: [{ type: "text", text: "You've hit your limit" }] },
  },
  { type: "result", subtype: "error_during_execution", is_error: true, errors: ["rate limited"] },
];

async function start(queryFn: QueryFn): Promise<BridgeServer> {
  server = await createTestBridgeServer(
    { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root },
    { queryFn, log: () => undefined },
  );
  return server;
}

async function connect(port: number, protocolVersion: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin: ORIGIN });
  sockets.push(ws);
  const messages: BridgeEvent[] = [];
  ws.on("message", (data) => messages.push(JSON.parse(data.toString()) as BridgeEvent));
  await new Promise<void>((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  ws.send(JSON.stringify({ type: "app.hello", protocolVersion, token: TOKEN }));
  await vi.waitFor(() => expect(messages.length).toBeGreaterThanOrEqual(2));
  return { ws, messages };
}

const assign = () =>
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
  });

const types = (events: BridgeEvent[]) => events.map((e) => e.type);

describe("claude.usage via WebSocket (#15)", () => {
  it("rejoué juste après bridge.snapshot, « inconnu » tant que rien n'est observé", async () => {
    const s = await start(fakeQuery([]));
    const c = await connect(s.port, PROTOCOL_VERSION);
    await vi.waitFor(() => expect(c.messages.length).toBeGreaterThanOrEqual(3));
    expect(types(c.messages).slice(0, 3)).toEqual([
      "bridge.hello",
      "bridge.snapshot",
      "claude.usage",
    ]);
    expect(c.messages[2]).toEqual({ type: "claude.usage", usage: { status: "unknown" } });
  });

  it("une connexion de version < 14 ne reçoit ni claude.usage ni usage_limit", async () => {
    const s = await start(fakeQuery(limited));
    const recent = await connect(s.port, PROTOCOL_VERSION);
    const old = await connect(s.port, OLD_VERSION);
    recent.ws.send(assign());
    await vi.waitFor(() => expect(types(recent.messages)).toContain("task.failed"));
    await vi.waitFor(() => expect(types(old.messages)).toContain("task.failed"));

    const failed = (c: typeof recent) =>
      c.messages.find((m): m is Extract<BridgeEvent, { type: "task.failed" }> => {
        return m.type === "task.failed";
      });
    expect(failed(recent)?.reason).toBe("usage_limit");
    expect(failed(old)?.reason).toBe("execution_error");

    // Version récente : claude.usage limit_reached AVANT la fin de tâche.
    const usages = recent.messages.filter((m) => m.type === "claude.usage");
    const last = usages.at(-1);
    expect(last).toMatchObject({
      usage: { status: "available", session: { percent: 100, level: "limit_reached" } },
    });
    expect(recent.messages.findLastIndex((m) => m.type === "claude.usage")).toBeLessThan(
      recent.messages.findIndex((m) => m.type === "task.failed"),
    );
    expect(types(old.messages)).not.toContain("claude.usage");
  });

  it("le rejeu à une connexion tardive : dernier état connu, usage_limit converti pour une version < 14", async () => {
    const s = await start(fakeQuery(limited));
    const first = await connect(s.port, PROTOCOL_VERSION);
    first.ws.send(assign());
    await vi.waitFor(() => expect(types(first.messages)).toContain("task.failed"));

    const late = await connect(s.port, PROTOCOL_VERSION);
    await vi.waitFor(() => expect(types(late.messages)).toContain("claude.usage"));
    expect(late.messages.find((m) => m.type === "claude.usage")).toMatchObject({
      usage: { status: "available", session: { level: "limit_reached" } },
    });

    const oldLate = await connect(s.port, OLD_VERSION);
    const snapshot = oldLate.messages.find((m) => m.type === "bridge.snapshot");
    expect(snapshot).toMatchObject({
      finished: [{ type: "task.failed", reason: "execution_error" }],
    });
    const recentSnapshot = late.messages.find((m) => m.type === "bridge.snapshot");
    expect(recentSnapshot).toMatchObject({
      finished: [{ type: "task.failed", reason: "usage_limit" }],
    });
  });
});
