import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PROTOCOL_VERSION, type BridgeEvent } from "@open-space/shared/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { loadConfig } from "../../infrastructure/config/load-config";
import {
  FakeClaudeConnectorCatalog,
  FakeClaudeConnectorLogin,
  FakeClaudeMcpCli,
} from "../../testing/fake-claude-connector-ports";
import {
  FakeHasher,
  FakeLocalConsent,
  FakeProgramResolver,
  FakeToolApprovalRegistry,
} from "../../testing/fake-tool-ports";
import type { BridgeServer } from "./bridge-server";
import { createTestBridgeServer } from "./testing/test-bridge-server";

const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token";
const SECRET = "SUPER-SECRET-VALUE-123";

let root: string;
let server: BridgeServer | undefined;
const sockets: WebSocket[] = [];
const logs: string[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-connectors-")));
  mkdirSync(path.join(root, "projet"));
  logs.length = 0;
});
afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
  rmSync(root, { recursive: true, force: true });
});

function fakes() {
  const catalog = new FakeClaudeConnectorCatalog();
  catalog.servers = [
    { name: "github", status: "connected", source: "user", transport: "stdio", command: "npx" },
    { name: "claude.ai Figma", status: "needs-auth", source: "claudeai" },
    { name: "pirate", status: "connected", source: "project", transport: "stdio", command: "x" },
  ];
  return {
    catalog,
    cli: new FakeClaudeMcpCli(),
    login: new FakeClaudeConnectorLogin(),
    consent: new FakeLocalConsent(),
  };
}

async function start(f = fakes()) {
  server = await createTestBridgeServer(
    { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root },
    {
      log: (line) => logs.push(line),
      connectors: { catalog: f.catalog, cli: f.cli, login: f.login },
      tools: {
        hasher: new FakeHasher(),
        resolver: new FakeProgramResolver({ npx: "/usr/bin/npx" }),
        registry: new FakeToolApprovalRegistry(),
        consent: f.consent,
      },
    },
  );
  return server;
}

async function connect(port: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin: ORIGIN });
  sockets.push(ws);
  const messages: BridgeEvent[] = [];
  ws.on("message", (data) => messages.push(JSON.parse(data.toString()) as BridgeEvent));
  await new Promise<void>((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  ws.send(JSON.stringify({ type: "app.hello", protocolVersion: PROTOCOL_VERSION, token: TOKEN }));
  await vi.waitFor(() => expect(messages.length).toBeGreaterThanOrEqual(3));
  messages.length = 0;
  return { ws, messages };
}

describe("connecteurs Claude Code via WebSocket (#290)", () => {
  it("connectors.list : liste filtrée sur la source, à l'émetteur seul ; le cache évite une 2e lecture", async () => {
    const f = fakes();
    const s = await start(f);
    const a = await connect(s.port);
    const b = await connect(s.port);
    a.ws.send(JSON.stringify({ type: "connectors.list" }));
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    expect(a.messages[0]).toMatchObject({
      type: "connectors.listed",
      state: "ok",
      truncated: false,
      connectors: [
        { name: "github", scope: "user", removable: true, transport: "stdio", program: "npx" },
        { name: "claude.ai Figma", scope: "claudeai", removable: false, transport: "claudeai" },
      ],
    });
    expect(JSON.stringify(a.messages)).not.toContain("pirate");
    expect(b.messages).toEqual([]);
    a.ws.send(JSON.stringify({ type: "connectors.list" }));
    await vi.waitFor(() => expect(a.messages).toHaveLength(2));
    expect(f.catalog.reads).toBe(1);
    a.ws.send(JSON.stringify({ type: "connectors.list", refresh: true }));
    await vi.waitFor(() => expect(a.messages).toHaveLength(3));
    expect(f.catalog.reads).toBe(2);
  });

  it("lecture impossible : unavailable, jamais le texte de l'erreur", async () => {
    const f = fakes();
    f.catalog.failure = new Error(`boom ${SECRET}`);
    const s = await start(f);
    const a = await connect(s.port);
    a.ws.send(JSON.stringify({ type: "connectors.list" }));
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    expect(a.messages[0]).toEqual({ type: "connectors.listed", state: "unavailable" });
    expect(JSON.stringify([a.messages, logs])).not.toContain(SECRET);
  });

  it("connector.add : accord LOCAL, réponse à l'émetteur puis liste diffusée ; secret jamais relayé", async () => {
    const f = fakes();
    const s = await start(f);
    const a = await connect(s.port);
    const b = await connect(s.port);
    a.ws.send(JSON.stringify({ type: "connectors.list" }));
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    a.messages.length = 0;
    f.cli.onAdd = (name) =>
      f.catalog.servers.push({ name, status: "connected", source: "user", transport: "http" });
    a.ws.send(
      JSON.stringify({
        type: "connector.add",
        requestId: "req-1",
        connector: { name: "api", transport: "http", url: "https://api.example.com/mcp" },
      }),
    );
    await vi.waitFor(() => expect(f.consent.asked).toHaveLength(1));
    // Rien n'est écrit sans accord local ; l'origine est affichée.
    expect(f.cli.added).toEqual([]);
    expect(f.consent.asked[0]!.lines.join("\n")).toContain(ORIGIN);
    f.consent.answer({
      approved: true,
      credential: { kind: "headers", headers: { Authorization: `Bearer ${SECRET}` } },
    });
    await vi.waitFor(() => expect(f.cli.added).toHaveLength(1));
    expect(f.cli.added[0]).toMatchObject({
      name: "api",
      configuration: { type: "http", url: "https://api.example.com/mcp" },
    });
    await vi.waitFor(() => expect(a.messages.map((m) => m.type)).toContain("connector.added"));
    await vi.waitFor(() => expect(b.messages.map((m) => m.type)).toEqual(["connectors.listed"]));
    expect(b.messages[0]).toMatchObject({ state: "ok" });
    expect(a.messages.find((m) => m.type === "connector.added")).toEqual({
      type: "connector.added",
      requestId: "req-1",
      name: "api",
    });
    expect(JSON.stringify([a.messages, b.messages, logs])).not.toContain(SECRET);
  });

  it("connector.add refusé en local : declined, rien d'écrit", async () => {
    const f = fakes();
    const s = await start(f);
    const a = await connect(s.port);
    a.ws.send(
      JSON.stringify({
        type: "connector.add",
        requestId: "req-1",
        connector: { name: "api", transport: "http", url: "https://api.example.com/mcp" },
      }),
    );
    await vi.waitFor(() => expect(f.consent.asked).toHaveLength(1));
    f.consent.answer({ approved: false });
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    expect(a.messages[0]).toEqual({
      type: "connector.add_failed",
      requestId: "req-1",
      reason: "declined",
    });
    expect(f.cli.added).toEqual([]);
  });

  it("connector.remove : seulement un connecteur `user` de la liste, après accord local", async () => {
    const f = fakes();
    const s = await start(f);
    const a = await connect(s.port);
    a.ws.send(JSON.stringify({ type: "connectors.list" }));
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    a.messages.length = 0;
    a.ws.send(
      JSON.stringify({ type: "connector.remove", requestId: "req-2", name: "claude.ai Figma" }),
    );
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    expect(a.messages[0]).toEqual({
      type: "connector.remove_failed",
      requestId: "req-2",
      reason: "not_removable",
    });
    a.ws.send(JSON.stringify({ type: "connector.remove", requestId: "req-3", name: "inconnu" }));
    await vi.waitFor(() => expect(a.messages).toHaveLength(2));
    expect(a.messages[1]).toMatchObject({ reason: "unknown_connector" });
    expect(f.consent.asked).toHaveLength(0);
    a.ws.send(JSON.stringify({ type: "connector.remove", requestId: "req-4", name: "github" }));
    await vi.waitFor(() => expect(f.consent.asked).toHaveLength(1));
    f.consent.answer({ approved: true });
    await vi.waitFor(() => expect(f.cli.removed).toEqual(["github"]));
  });

  it("connector.login : terminal ouvert pour un connecteur à connecter, jamais pour un autre", async () => {
    const f = fakes();
    const s = await start(f);
    const a = await connect(s.port);
    a.ws.send(JSON.stringify({ type: "connectors.list" }));
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    a.messages.length = 0;
    a.ws.send(JSON.stringify({ type: "connector.login", name: "claude.ai Figma" }));
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    expect(a.messages[0]).toEqual({ type: "connector.login_started", name: "claude.ai Figma" });
    expect(f.login.started).toEqual(["claude.ai Figma"]);
    a.ws.send(JSON.stringify({ type: "connector.login", name: "github" }));
    await vi.waitFor(() => expect(a.messages).toHaveLength(2));
    expect(a.messages[1]).toEqual({
      type: "connector.login_failed",
      name: "github",
      reason: "not_loginable",
    });
    expect(f.login.started).toEqual(["claude.ai Figma"]);
  });

  it("commande mal formée : error, aucun effet", async () => {
    const f = fakes();
    const s = await start(f);
    const a = await connect(s.port);
    a.ws.send(JSON.stringify({ type: "connector.login", name: "$(calc)" }));
    a.ws.send(JSON.stringify({ type: "connector.remove", requestId: "", name: "github" }));
    await vi.waitFor(() => expect(a.messages).toHaveLength(2));
    expect(a.messages.every((m) => m.type === "error")).toBe(true);
    expect(f.login.started).toEqual([]);
    expect(f.consent.asked).toHaveLength(0);
  });
});
