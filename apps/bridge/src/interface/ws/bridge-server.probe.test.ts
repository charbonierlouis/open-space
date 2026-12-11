// Sonde d'adresse MCP (#192) de bout en bout : vraie racine de composition, sonde simulée (jamais
// une requête réseau), vrais sockets sur 127.0.0.1.
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { PROTOCOL_VERSION, type BridgeEvent } from "@open-space/shared/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { QueryFn } from "../../infrastructure/claude-sdk/claude-agent-session-launcher";
import { loadConfig } from "../../infrastructure/config/load-config";
import { FakeLogger } from "../../testing/fake-logger";
import { FakeMcpAuthDiscovery } from "../../testing/fake-oauth-ports";
import { exchange, FakeMcpServerProbe, openInitialize } from "../../testing/fake-probe-ports";
import type { BridgeServer } from "./bridge-server";
import { createTestBridgeServer } from "./testing/test-bridge-server";

const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token";

let root: string;
let server: BridgeServer | undefined;
const sockets: WebSocket[] = [];
const logger = new FakeLogger();
const logs: string[] = [];
let probe: FakeMcpServerProbe;

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-probe-")));
  mkdirSync(path.join(root, "ws"), { recursive: true });
  mkdirSync(path.join(root, "plugins"), { recursive: true });
  logger.infos.length = 0;
  logs.length = 0;
  probe = new FakeMcpServerProbe();
});
afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
  rmSync(root, { recursive: true, force: true });
});

const queryFn: QueryFn = () =>
  Object.assign((async function* () {})() as AsyncGenerator<SDKMessage>, {
    close: () => {},
  }) as unknown as Query;

async function start() {
  server = await createTestBridgeServer(
    {
      ...loadConfig({}),
      port: 0,
      token: TOKEN,
      workspaceRoot: path.join(root, "ws"),
      pluginsRoot: path.join(root, "plugins"),
      dataDir: path.join(root, "data"),
    },
    {
      queryFn,
      logger,
      log: (line) => logs.push(line),
      probe,
      oauth: { discovery: new FakeMcpAuthDiscovery() },
    },
  );
  return server;
}

async function connect(port: number, version: number = PROTOCOL_VERSION) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin: ORIGIN });
  sockets.push(ws);
  const messages: BridgeEvent[] = [];
  ws.on("message", (data) => messages.push(JSON.parse(data.toString()) as BridgeEvent));
  await new Promise<void>((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  ws.send(
    JSON.stringify({
      type: "app.hello",
      protocolVersion: version,
      maxProtocolVersion: version,
      token: TOKEN,
    }),
  );
  await vi.waitFor(() => expect(messages.length).toBeGreaterThanOrEqual(2));
  await new Promise((resolve) => setTimeout(resolve, 50));
  messages.length = 0;
  return { ws, messages };
}

const probeCommand = (requestId: string, url: string) =>
  JSON.stringify({ type: "tools.probe", requestId, url });

describe("tools.probe via WebSocket (#192)", () => {
  it("réponse à l'émetteur seul, sans corps ni adresse, ni dans le message ni dans les journaux", async () => {
    probe.onInitialize = () => Promise.resolve(openInitialize());
    const s = await start();
    const a = await connect(s.port);
    const b = await connect(s.port);
    a.ws.send(probeCommand("probe-1", "https://secret-host.example/mcp"));
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    expect(a.messages[0]).toEqual({
      type: "tools.probed",
      requestId: "probe-1",
      outcome: "open",
      transport: "http",
      serverName: "Acme",
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(b.messages).toEqual([]);
    expect(JSON.stringify([logger.infos, logs])).not.toContain("secret-host");
  });

  it("http: vers un hôte non local : invalid, avant toute requête", async () => {
    const s = await start();
    const a = await connect(s.port);
    a.ws.send(probeCommand("probe-2", "http://mcp.example/mcp"));
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    expect(a.messages[0]).toEqual({
      type: "tools.probed",
      requestId: "probe-2",
      outcome: "invalid",
    });
    expect(probe.calls).toEqual([]);
  });

  it("commande mal formée : error avec requestId, aucune requête", async () => {
    const s = await start();
    const a = await connect(s.port);
    a.ws.send(JSON.stringify({ type: "tools.probe", requestId: "probe-3", url: 42 }));
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    expect(a.messages[0]).toMatchObject({ type: "error", requestId: "probe-3" });
    expect(probe.calls).toEqual([]);
  });

  it("version négociée 19 : error « type de commande inconnu », aucune requête", async () => {
    const s = await start();
    const old = await connect(s.port, 19);
    old.ws.send(probeCommand("probe-4", "https://mcp.example/mcp"));
    await vi.waitFor(() => expect(old.messages).toHaveLength(1));
    expect(old.messages[0]).toEqual({
      type: "error",
      message: "type de commande inconnu",
      requestId: "probe-4",
    });
    expect(probe.calls).toEqual([]);
  });

  it("la fermeture de la connexion interrompt la sonde en cours", async () => {
    probe.onInitialize = () => new Promise(() => undefined);
    const s = await start();
    const a = await connect(s.port);
    a.ws.send(probeCommand("probe-5", "https://mcp.example/mcp"));
    await vi.waitFor(() => expect(probe.calls).toHaveLength(1));
    expect(probe.signals[0]?.aborted).toBe(false);
    a.ws.close();
    await vi.waitFor(() => expect(probe.signals[0]?.aborted).toBe(true));
  });

  it("budget : une sonde à la fois par connexion, la suivante est rate_limited", async () => {
    probe.onInitialize = () => new Promise(() => undefined);
    const s = await start();
    const a = await connect(s.port);
    a.ws.send(probeCommand("probe-6", "https://mcp.example/mcp"));
    await vi.waitFor(() => expect(probe.calls).toHaveLength(1));
    a.ws.send(probeCommand("probe-7", "https://mcp.example/mcp"));
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    expect(a.messages[0]).toEqual({
      type: "tools.probed",
      requestId: "probe-7",
      outcome: "rate_limited",
    });
    expect(probe.calls).toHaveLength(1);
  });

  it("un serveur qui répond 403 donne key_required", async () => {
    probe.onInitialize = () => Promise.resolve(exchange(403));
    const s = await start();
    const a = await connect(s.port);
    a.ws.send(probeCommand("probe-8", "https://mcp.example/mcp"));
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    expect(a.messages[0]).toEqual({
      type: "tools.probed",
      requestId: "probe-8",
      outcome: "key_required",
    });
  });
});
