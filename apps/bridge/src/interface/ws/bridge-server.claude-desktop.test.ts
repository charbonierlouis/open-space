import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PROTOCOL_VERSION, type BridgeEvent } from "@open-space/shared/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { loadConfig } from "../../infrastructure/config/load-config";
import { FakeClaudeConfigReader } from "../../testing/fake-claude-config-reader";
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
const VARIABLE = "YOUTUBE_API_KEY_NAME";
const ARGUMENT = "--client-secret-argument";
const FULL_PATH = "C:\\Users\\ada\\tools\\youtube-mcp.exe";

let root: string;
let server: BridgeServer | undefined;
const sockets: WebSocket[] = [];
const logs: string[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-desktop-import-")));
  logs.length = 0;
});
afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
  rmSync(root, { recursive: true, force: true });
});

function fakes() {
  const claudeConfig = new FakeClaudeConfigReader();
  claudeConfig.desktop = {
    state: "ok",
    value: {
      truncated: false,
      declarations: [
        {
          name: "youtube",
          transport: "stdio",
          command: FULL_PATH,
          args: [ARGUMENT],
          env: { [VARIABLE]: SECRET },
          url: undefined,
          headers: {},
        },
        {
          name: "github",
          transport: "stdio",
          command: "npx",
          args: [],
          env: {},
          url: undefined,
          headers: {},
        },
      ],
    },
  };
  const catalog = new FakeClaudeConnectorCatalog();
  catalog.servers = [
    { name: "github", status: "connected", source: "user", transport: "stdio", command: "npx" },
  ];
  const cli = new FakeClaudeMcpCli();
  cli.onAdd = (name) =>
    catalog.servers.push({ name, status: "connected", source: "user", transport: "stdio" });
  return { claudeConfig, catalog, cli, consent: new FakeLocalConsent() };
}

async function start(f = fakes()) {
  server = await createTestBridgeServer(
    { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root },
    {
      log: (line) => logs.push(line),
      claudeConfig: f.claudeConfig,
      connectors: { catalog: f.catalog, cli: f.cli, login: new FakeClaudeConnectorLogin() },
      tools: {
        hasher: new FakeHasher(),
        resolver: new FakeProgramResolver({ npx: "/usr/bin/npx" }).addFile(
          FULL_PATH,
          "C:\\Windows\\System32\\cmd.exe",
        ),
        registry: new FakeToolApprovalRegistry(),
        consent: f.consent,
      },
    },
  );
  return server;
}

async function connect(port: number, protocolVersion = PROTOCOL_VERSION) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin: ORIGIN });
  sockets.push(ws);
  const messages: BridgeEvent[] = [];
  ws.on("message", (data) => messages.push(JSON.parse(data.toString()) as BridgeEvent));
  await new Promise<void>((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  ws.send(JSON.stringify({ type: "app.hello", protocolVersion, token: TOKEN }));
  await vi.waitFor(() => expect(messages.length).toBeGreaterThanOrEqual(3));
  messages.length = 0;
  return { ws, messages };
}

type Discovered = Extract<BridgeEvent, { type: "connectors.claude_desktop_discovered" }>;

describe("import des connecteurs de Claude Desktop via WebSocket (#358, v29)", () => {
  it("découverte : entrées sans secret à l'émetteur seul, doublon avec Claude Code refusé", async () => {
    const f = fakes();
    const s = await start(f);
    const a = await connect(s.port);
    const b = await connect(s.port);
    a.ws.send(JSON.stringify({ type: "connectors.discover_claude_desktop" }));
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    const event = a.messages[0] as Discovered;
    expect(event).toMatchObject({
      type: "connectors.claude_desktop_discovered",
      state: "ok",
      truncated: false,
      entries: [
        {
          sourceName: "youtube",
          name: "youtube",
          transport: "stdio",
          program: "youtube-mcp.exe",
          secretCount: 1,
          importable: true,
        },
        { sourceName: "github", importable: false, refusal: "already_in_claude_code" },
      ],
    });
    expect(b.messages).toEqual([]);
    for (const hidden of [SECRET, VARIABLE, ARGUMENT, FULL_PATH, "Users"]) {
      expect(JSON.stringify([a.messages, b.messages, logs])).not.toContain(hidden);
    }
    // Rien n'a été écrit.
    expect(f.cli.added).toEqual([]);
    expect(f.consent.asked).toHaveLength(0);
  });

  it("source absente : état seul", async () => {
    const f = fakes();
    f.claudeConfig.desktop = { state: "absent" };
    const s = await start(f);
    const a = await connect(s.port);
    a.ws.send(JSON.stringify({ type: "connectors.discover_claude_desktop" }));
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    expect(a.messages[0]).toEqual({
      type: "connectors.claude_desktop_discovered",
      state: "absent",
    });
  });

  it("import : accord LOCAL, réponse à l'émetteur seul, puis connectors.listed diffusé ; rien de secret", async () => {
    const f = fakes();
    const s = await start(f);
    const a = await connect(s.port);
    const b = await connect(s.port);
    a.ws.send(JSON.stringify({ type: "connectors.discover_claude_desktop" }));
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    const entryId = (a.messages[0] as Discovered & { entries: { entryId: string }[] }).entries[0]!
      .entryId;
    a.messages.length = 0;
    a.ws.send(JSON.stringify({ type: "connector.import", requestId: "req-1", entryId }));
    await vi.waitFor(() => expect(f.consent.asked).toHaveLength(1));
    // Rien n'est écrit sans accord ; les NOMS de variables ne sont que dans l'accord local.
    expect(f.cli.added).toEqual([]);
    expect(f.consent.asked[0]!.lines.join("\n")).toContain(VARIABLE);
    expect(f.consent.asked[0]!.collects).toBe("none");
    f.consent.answer({ approved: true });
    await vi.waitFor(() => expect(f.cli.added).toHaveLength(1));
    await vi.waitFor(() => expect(a.messages.map((m) => m.type)).toContain("connector.imported"));
    expect(a.messages.find((m) => m.type === "connector.imported")).toEqual({
      type: "connector.imported",
      requestId: "req-1",
      name: "youtube",
    });
    await vi.waitFor(() => expect(b.messages.map((m) => m.type)).toEqual(["connectors.listed"]));
    expect(b.messages[0]).toMatchObject({ state: "ok" });
    for (const hidden of [SECRET, VARIABLE, ARGUMENT, FULL_PATH]) {
      expect(JSON.stringify([a.messages, b.messages, logs])).not.toContain(hidden);
    }
  });

  it("import refusé en local : declined ; entrée inconnue : unknown_entry sans accord", async () => {
    const f = fakes();
    const s = await start(f);
    const a = await connect(s.port);
    a.ws.send(
      JSON.stringify({ type: "connector.import", requestId: "req-0", entryId: "inconnue" }),
    );
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    expect(a.messages[0]).toEqual({
      type: "connector.import_failed",
      requestId: "req-0",
      reason: "unknown_entry",
    });
    a.ws.send(JSON.stringify({ type: "connectors.discover_claude_desktop" }));
    await vi.waitFor(() => expect(a.messages).toHaveLength(2));
    const entryId = (a.messages[1] as Discovered & { entries: { entryId: string }[] }).entries[0]!
      .entryId;
    a.ws.send(JSON.stringify({ type: "connector.import", requestId: "req-1", entryId }));
    await vi.waitFor(() => expect(f.consent.asked).toHaveLength(1));
    f.consent.answer({ approved: false });
    await vi.waitFor(() => expect(a.messages).toHaveLength(3));
    expect(a.messages[2]).toEqual({
      type: "connector.import_failed",
      requestId: "req-1",
      reason: "declined",
    });
    expect(f.cli.added).toEqual([]);
  });

  it("commande invalide : error, rien de lu ni d'écrit", async () => {
    const f = fakes();
    const s = await start(f);
    const a = await connect(s.port);
    a.ws.send(JSON.stringify({ type: "connector.import", requestId: "req-1", entryId: "a b" }));
    a.ws.send(
      JSON.stringify({ type: "connector.import", requestId: "req-2", entryId: "abc", name: "x" }),
    );
    await vi.waitFor(() => expect(a.messages).toHaveLength(2));
    expect(a.messages.map((m) => m.type)).toEqual(["error", "error"]);
    expect(f.claudeConfig.calls).toEqual([]);
    expect(f.consent.asked).toHaveLength(0);
  });

  it("version négociée 28 : error pour les deux commandes, rien de lu ni d'écrit", async () => {
    const f = fakes();
    const s = await start(f);
    const a = await connect(s.port, 28);
    a.ws.send(JSON.stringify({ type: "connectors.discover_claude_desktop" }));
    a.ws.send(JSON.stringify({ type: "connector.import", requestId: "req-1", entryId: "abc" }));
    await vi.waitFor(() => expect(a.messages).toHaveLength(2));
    expect(a.messages.map((m) => m.type)).toEqual(["error", "error"]);
    expect(f.claudeConfig.calls).toEqual([]);
    expect(f.consent.asked).toHaveLength(0);
    expect(f.cli.added).toEqual([]);
  });
});
