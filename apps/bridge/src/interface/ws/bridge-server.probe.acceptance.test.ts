// Recette de #192 : `tools.probe` par WebSocket contre un bridge de test réel (vraie composition,
// vrai client HTTP borné, vraie découverte OAuth) et de faux serveurs MCP sur 127.0.0.1 (port 0).
// Aucune requête vers un service externe.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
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
import { FakeCredentialStore, FakeToolApprovalRegistry } from "../../testing/fake-tool-ports";
import type { BridgeServer } from "./bridge-server";
import { createTestBridgeServer } from "./testing/test-bridge-server";

const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token";
const TRAP = "TRAP-SECRET-7f3a";

let root: string;
let bridge: BridgeServer | undefined;
const sockets: WebSocket[] = [];
const servers: Server[] = [];
const seen: { method: string; url: string }[] = [];
const logger = new FakeLogger();
const logs: string[] = [];
let approvals: FakeToolApprovalRegistry;
let credentials: FakeCredentialStore;

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-probe-qa-")));
  mkdirSync(path.join(root, "ws"), { recursive: true });
  mkdirSync(path.join(root, "plugins"), { recursive: true });
  logger.infos.length = 0;
  logs.length = 0;
  seen.length = 0;
  approvals = new FakeToolApprovalRegistry();
  credentials = new FakeCredentialStore();
});
afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await bridge?.close();
  bridge = undefined;
  await Promise.all(
    servers.splice(0).map(
      (s) =>
        new Promise<void>((resolve) => {
          s.closeAllConnections();
          s.close(() => resolve());
        }),
    ),
  );
  rmSync(root, { recursive: true, force: true });
});

const queryFn: QueryFn = () =>
  Object.assign((async function* () {})() as AsyncGenerator<SDKMessage>, {
    close: () => {},
  }) as unknown as Query;

async function start() {
  bridge = await createTestBridgeServer(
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
      tools: { registry: approvals, credentials },
    },
  );
  return bridge;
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

async function serve(
  handler: (req: IncomingMessage, res: ServerResponse, base: string) => void,
): Promise<string> {
  let base = "";
  const server = createServer((req, res) => {
    seen.push({ method: req.method ?? "", url: req.url ?? "" });
    req.resume();
    req.on("end", () => handler(req, res, base));
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return base;
}

const probeCommand = (requestId: string, url: string) =>
  JSON.stringify({ type: "tools.probe", requestId, url });

async function probe(
  c: { ws: WebSocket; messages: BridgeEvent[] },
  requestId: string,
  url: string,
): Promise<BridgeEvent> {
  const before = c.messages.length;
  c.ws.send(probeCommand(requestId, url));
  await vi.waitFor(() => expect(c.messages.length).toBeGreaterThan(before), { timeout: 8_000 });
  return c.messages[before]!;
}

const noEffect = () => {
  expect(approvals.approvals.size).toBe(0);
  expect(credentials.entries.size).toBe(0);
};

const trapHeaders = {
  "Set-Cookie": `sid=${TRAP}; Path=/`,
  "X-Trap": TRAP,
  "Content-Type": "application/json",
};

describe("recette #192 : tools.probe par WebSocket sur de faux serveurs MCP", () => {
  it("critère 1 : serveur protégé par OAuth : oauth, sans autre saisie", async () => {
    const base = await serve((req, res, origin) => {
      if (req.url === "/mcp") {
        return void res
          .writeHead(401, {
            "WWW-Authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
          })
          .end();
      }
      if (req.url === "/.well-known/oauth-protected-resource/mcp") {
        return void res
          .writeHead(200, { "Content-Type": "application/json" })
          .end(JSON.stringify({ resource: `${origin}/mcp`, authorization_servers: [origin] }));
      }
      if (req.url === "/.well-known/oauth-authorization-server") {
        return void res.writeHead(200, { "Content-Type": "application/json" }).end(
          JSON.stringify({
            issuer: origin,
            authorization_endpoint: `${origin}/authorize`,
            token_endpoint: `${origin}/token`,
            registration_endpoint: `${origin}/register`,
            code_challenge_methods_supported: ["S256"],
          }),
        );
      }
      res.writeHead(404).end();
    });
    const s = await start();
    const a = await connect(s.port);
    expect(await probe(a, "oauth-1", `${base}/mcp`)).toEqual({
      type: "tools.probed",
      requestId: "oauth-1",
      outcome: "oauth",
    });
    noEffect();
  });

  it("critère 2 : serveur ouvert en HTTP : nom annoncé et transport http", async () => {
    const base = await serve((_req, res) =>
      res.writeHead(200, { "Content-Type": "application/json" }).end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: { protocolVersion: "2025-06-18", serverInfo: { name: "linear-mcp" } },
        }),
      ),
    );
    const s = await start();
    const a = await connect(s.port);
    expect(await probe(a, "open-1", `${base}/mcp`)).toEqual({
      type: "tools.probed",
      requestId: "open-1",
      outcome: "open",
      transport: "http",
      serverName: "linear-mcp",
    });
    noEffect();
  });

  it("critère 2 : ancien transport SSE : open en sse", async () => {
    const base = await serve((req, res) => {
      if (req.method === "POST") return void res.writeHead(405).end();
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write("event: endpoint\ndata: /messages?session_id=1\n\n");
    });
    const s = await start();
    const a = await connect(s.port);
    expect(await probe(a, "sse-1", `${base}/sse`)).toEqual({
      type: "tools.probed",
      requestId: "sse-1",
      outcome: "open",
      transport: "sse",
    });
    noEffect();
  });

  it("critère 3 : page HTML : not_mcp ; port fermé : unreachable ; rien n'est ajouté", async () => {
    const html = await serve((_req, res) =>
      res.writeHead(200, { "Content-Type": "text/html" }).end("<html>hello</html>"),
    );
    const closed = await serve((_req, res) => res.end());
    const closedPort = new URL(closed).port;
    await new Promise<void>((resolve) => {
      const srv = servers.pop()!;
      srv.closeAllConnections();
      srv.close(() => resolve());
    });
    const s = await start();
    const a = await connect(s.port);
    expect(await probe(a, "nm-1", `${html}/mcp`)).toEqual({
      type: "tools.probed",
      requestId: "nm-1",
      outcome: "not_mcp",
    });
    expect(await probe(a, "un-1", `http://127.0.0.1:${closedPort}/mcp`)).toEqual({
      type: "tools.probed",
      requestId: "un-1",
      outcome: "unreachable",
    });
    noEffect();
  });

  it("critère 4 : http: vers un hôte non local : invalid, aucune requête (aucun serveur touché)", async () => {
    const base = await serve((_req, res) => res.writeHead(200).end());
    const s = await start();
    const a = await connect(s.port);
    // 127.0.0.1 est local ; l'hôte non local ne résout vers rien et ne doit même pas être résolu.
    expect(await probe(a, "inv-1", "http://mcp.example.invalid/mcp")).toEqual({
      type: "tools.probed",
      requestId: "inv-1",
      outcome: "invalid",
    });
    expect(await probe(a, "inv-2", "http://192.168.1.10/mcp")).toEqual({
      type: "tools.probed",
      requestId: "inv-2",
      outcome: "invalid",
    });
    expect(seen).toEqual([]);
    void base;
  });

  it("critère 5 : corps, en-têtes et cookies piégés ne partent jamais vers le navigateur", async () => {
    const trapBody = `{"jsonrpc":"2.0","id":1,"error":{"code":-1,"message":"${TRAP}"},"leak":"${TRAP}"}`;
    const notMcp = await serve((_req, res) => res.writeHead(200, trapHeaders).end(trapBody));
    const forbidden = await serve((_req, res) =>
      res.writeHead(403, trapHeaders).end(`{"detail":"${TRAP}"}`),
    );
    const oauthLike = await serve((_req, res) =>
      res
        .writeHead(401, { ...trapHeaders, "WWW-Authenticate": `Bearer realm="${TRAP}"` })
        .end(TRAP),
    );
    const open = await serve((_req, res) =>
      res.writeHead(200, { ...trapHeaders, "Mcp-Session-Id": `sess-${TRAP}` }).end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: {
            protocolVersion: "2025-06-18",
            serverInfo: { name: "ok", version: TRAP },
            instructions: TRAP,
          },
        }),
      ),
    );
    const s = await start();
    const a = await connect(s.port);
    for (const [i, url] of [notMcp, forbidden, oauthLike, open].entries()) {
      await probe(a, `trap-${i}`, `${url}/mcp`);
    }
    expect(a.messages).toHaveLength(4);
    const raw = JSON.stringify(a.messages);
    expect(raw).not.toContain(TRAP);
    for (const m of a.messages) {
      expect(
        Object.keys(m).every((k) =>
          ["type", "requestId", "outcome", "transport", "serverName"].includes(k),
        ),
      ).toBe(true);
    }
    expect(JSON.stringify([logger.infos, logs])).not.toContain(TRAP);
  });

  it("version : un client en v19 reçoit error avec requestId, aucune requête", async () => {
    const base = await serve((_req, res) => res.writeHead(200).end());
    const s = await start();
    const old = await connect(s.port, 19);
    expect(await probe(old, "v19", `${base}/mcp`)).toMatchObject({
      type: "error",
      requestId: "v19",
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(seen).toEqual([]);
  });

  it("budget : la 11e sonde dans la minute est rate_limited, sans requête", async () => {
    const base = await serve((_req, res) =>
      res.writeHead(200, { "Content-Type": "text/html" }).end("x"),
    );
    const s = await start();
    const a = await connect(s.port);
    for (let i = 0; i < 10; i += 1) {
      expect(await probe(a, `b-${i}`, `${base}/mcp`)).toMatchObject({ outcome: "not_mcp" });
    }
    const requests = seen.length;
    expect(await probe(a, "b-10", `${base}/mcp`)).toEqual({
      type: "tools.probed",
      requestId: "b-10",
      outcome: "rate_limited",
    });
    expect(seen.length).toBe(requests);
  });

  it("budget : une seconde sonde pendant une première en cours est rate_limited, sans requête", async () => {
    let release: (() => void) | undefined;
    const slow = await serve((_req, res) => {
      release = () => res.writeHead(200, { "Content-Type": "text/html" }).end("x");
    });
    const s = await start();
    const a = await connect(s.port);
    a.ws.send(probeCommand("slow-1", `${slow}/mcp`));
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    expect(await probe(a, "slow-2", `${slow}/mcp`)).toEqual({
      type: "tools.probed",
      requestId: "slow-2",
      outcome: "rate_limited",
    });
    expect(seen).toHaveLength(1);
    release?.();
    await vi.waitFor(() => expect(a.messages).toHaveLength(2));
  });

  it("destinataire : seul l'émetteur reçoit la réponse ; journal sans URL", async () => {
    const base = await serve((_req, res) => res.writeHead(404).end());
    const s = await start();
    const a = await connect(s.port);
    const b = await connect(s.port);
    await probe(a, "dest-1", `${base}/very-private-path`);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(b.messages).toEqual([]);
    const journal = JSON.stringify([logger.infos, logs]);
    expect(journal).not.toContain("very-private-path");
    expect(journal).not.toContain(base);
    expect(journal).not.toContain(new URL(base).port);
  });

  it("fermeture de connexion pendant une sonde : le bridge survit et sert un autre client", async () => {
    const hang = await serve(() => undefined);
    const ok = await serve((_req, res) => res.writeHead(404).end());
    const s = await start();
    const a = await connect(s.port);
    a.ws.send(probeCommand("hang-1", `${hang}/mcp`));
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    a.ws.close();
    await new Promise((resolve) => setTimeout(resolve, 150));
    const b = await connect(s.port);
    expect(await probe(b, "after", `${ok}/mcp`)).toMatchObject({
      type: "tools.probed",
      requestId: "after",
    });
  });
});
