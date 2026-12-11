// Découverte des outils installés dans Claude (#148) de bout en bout : vraie racine de composition,
// vrai lecteur de fichiers sur un faux dossier personnel (fixtures anonymisées), SDK simulé.
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { PROTOCOL_VERSION, type BridgeEvent } from "@open-space/shared/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { QueryFn } from "../../infrastructure/claude-sdk/claude-agent-session-launcher";
import { locateClaudeConfig } from "../../infrastructure/claude-config/claude-config-locations";
import { FileClaudeConfigReader } from "../../infrastructure/claude-config/file-claude-config-reader";
import { loadConfig } from "../../infrastructure/config/load-config";
import { NodeWorkspaceFileSystem } from "../../infrastructure/fs/node-workspace-file-system";
import { FakeLogger } from "../../testing/fake-logger";
import {
  FakeCredentialStore,
  FakeHasher,
  FakeLocalConsent,
  FakeProgramResolver,
  FakeToolApprovalRegistry,
} from "../../testing/fake-tool-ports";
import type { BridgeServer } from "./bridge-server";
import { createTestBridgeServer } from "./testing/test-bridge-server";

const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token";
const FIXTURES = new URL("../../infrastructure/claude-config/fixtures/", import.meta.url).pathname;

let root: string;
let home: string;
let server: BridgeServer | undefined;
const sockets: WebSocket[] = [];
const logger = new FakeLogger();
const logs: string[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-discovery-")));
  home = path.join(root, "home");
  mkdirSync(path.join(root, "ws", "projet"), { recursive: true });
  mkdirSync(path.join(root, "plugins"), { recursive: true });
  logger.infos.length = 0;
  logger.errors.length = 0;
  logs.length = 0;
  put(path.join(home, ".claude.json"), "claude-json.trapped.json");
  put(
    path.join(home, ".config/Claude/claude_desktop_config.json"),
    "claude-desktop-config.trapped.json",
  );
  put(path.join(root, "ws", "projet", ".mcp.json"), "mcp-json.trapped.json");
  put(path.join(home, ".claude/plugins/installed_plugins.json"), "installed-plugins.v2.json");
});
afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
  rmSync(root, { recursive: true, force: true });
});

function put(target: string, fixture: string) {
  mkdirSync(path.dirname(target), { recursive: true });
  cpSync(path.join(FIXTURES, fixture), target);
}

const captured: Options[] = [];
const queryFn: QueryFn = (params) => {
  captured.push(params.options ?? {});
  async function* gen() {
    yield {
      type: "result",
      subtype: "success",
      is_error: false,
      result: "OK",
      duration_ms: 5,
      num_turns: 1,
      total_cost_usd: 0.001,
      usage: {
        input_tokens: 1,
        output_tokens: 2,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
      },
    } as unknown as SDKMessage;
  }
  return Object.assign(gen(), { close: () => {} }) as unknown as Query;
};

function adapters() {
  return {
    hasher: new FakeHasher(),
    resolver: new FakeProgramResolver({ npx: "/usr/bin/npx" }),
    registry: new FakeToolApprovalRegistry(),
    credentials: new FakeCredentialStore(),
    consent: new FakeLocalConsent(),
  };
}

async function start(tools = adapters()) {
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
      tools,
      claudeConfig: new FileClaudeConfigReader({
        fs: new NodeWorkspaceFileSystem(),
        locations: locateClaudeConfig({ home, env: {}, platform: "linux" }),
        logger,
      }),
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

type Discovered = Extract<BridgeEvent, { type: "tools.discovered" }>;

async function discover(client: Awaited<ReturnType<typeof connect>>): Promise<Discovered> {
  client.ws.send(JSON.stringify({ type: "tools.discover" }));
  await vi.waitFor(() => expect(client.messages).toHaveLength(1));
  return client.messages.shift() as Discovered;
}

/** Instantané du dossier personnel : chemins, contenus et dates de modification. */
function snapshot(directory: string): Record<string, string> {
  const result: Record<string, string> = {};
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else result[full] = `${statSync(full).mtimeMs}:${readFileSync(full, "utf8")}`;
    }
  };
  walk(directory);
  return result;
}

describe("tools.discover via WebSocket (#148)", () => {
  it("réponse à l'émetteur seul ; aucune valeur secrète ni chemin dans le message ni dans les journaux", async () => {
    const s = await start();
    const a = await connect(s.port);
    const b = await connect(s.port);
    a.ws.send(JSON.stringify({ type: "tools.discover" }));
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    const raw = JSON.stringify(a.messages[0]);
    const discovered = a.messages[0] as Discovered;
    expect(discovered.type).toBe("tools.discovered");
    expect(discovered.sources.map((source) => source.state)).toEqual(["ok", "ok", "ok", "ok"]);
    expect(discovered.entries.length).toBeGreaterThan(10);
    expect(raw).not.toContain("FAUX");
    expect(raw).not.toContain(root);
    expect(raw).not.toContain("alice");
    expect(JSON.stringify([logger.infos, logger.errors, logs])).not.toContain("FAUX");
    expect(b.messages).toEqual([]);
  });

  it("une source invalide donne son état sans empêcher les autres, sans extrait du fichier", async () => {
    put(path.join(home, ".claude.json"), "claude-json.invalid.txt");
    const s = await start();
    const a = await connect(s.port);
    const discovered = await discover(a);
    expect(discovered.sources.map((source) => [source.source, source.state])).toEqual([
      ["claude_code_user", "invalid"],
      ["claude_code_project", "invalid"],
      ["claude_code_plugins", "ok"],
      ["claude_desktop", "ok"],
    ]);
    expect(discovered.entries.length).toBeGreaterThan(0);
    expect(JSON.stringify([discovered, logger.infos, logs])).not.toContain("FAUX");
  });

  it("version négociée 15 : error, rien n'est lu", async () => {
    const s = await start();
    const old = await connect(s.port, 15);
    old.ws.send(JSON.stringify({ type: "tools.discover" }));
    old.ws.send(
      JSON.stringify({
        type: "tools.store_secrets",
        requestId: "r1",
        entries: [{ entryId: "a", toolId: "b" }],
      }),
    );
    await vi.waitFor(() => expect(old.messages).toHaveLength(2));
    expect(old.messages).toEqual([
      { type: "error", message: "type de commande inconnu" },
      { type: "error", message: "type de commande inconnu", requestId: "r1" },
    ]);
  });

  it("n'écrit rien dans les fichiers de configuration de Claude (découverte puis rangement)", async () => {
    const before = snapshot(home);
    const s = await start();
    const a = await connect(s.port);
    const discovered = await discover(a);
    const entry = discovered.entries.find((e) => e.importable && e.tool.name === "api-headers")!;
    a.ws.send(
      JSON.stringify({
        type: "tools.store_secrets",
        requestId: "r1",
        entries: [{ entryId: entry.entryId, toolId: "api" }],
      }),
    );
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    expect(snapshot(home)).toEqual(before);
  });
});

describe("tools.store_secrets via WebSocket (#148)", () => {
  it("range les en-têtes relus dans le coffre, répond sans valeur, et ne relie rien", async () => {
    const tools = adapters();
    const s = await start(tools);
    const a = await connect(s.port);
    const b = await connect(s.port);
    const discovered = await discover(a);
    const entry = discovered.entries.find((e) => e.importable && e.tool.name === "api-headers")!;
    expect(entry.secretCount).toBe(2);
    a.ws.send(
      JSON.stringify({
        type: "tools.store_secrets",
        requestId: "r1",
        entries: [
          { entryId: entry.entryId, toolId: "api" },
          { entryId: "inconnu", toolId: "x" },
        ],
      }),
    );
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    expect(a.messages[0]).toEqual({
      type: "tools.secrets_stored",
      requestId: "r1",
      results: [
        { entryId: entry.entryId, toolId: "api", outcome: "stored" },
        { entryId: "inconnu", toolId: "x", outcome: "unknown_entry" },
      ],
    });
    expect(JSON.stringify(a.messages)).not.toContain("FAUX");
    expect([...tools.credentials.entries.values()]).toEqual([
      {
        kind: "headers",
        headers: {
          Authorization: "Bearer sk-FAUXFAUXFAUXFAUXFAUXFAUXFAUX0002",
          "X-Api-Key": "xoxb-0000-FAUXFAUXFAUX-0003",
        },
      },
    ]);
    // Ranger n'est pas relier : aucune autorisation, aucune demande, rien sur l'autre connexion.
    expect(tools.registry.approvals.size).toBe(0);
    expect(tools.consent.asked).toHaveLength(0);
    expect(b.messages).toEqual([]);
    expect(JSON.stringify([logger.infos, logger.errors, logs])).not.toContain("FAUX");
  });

  it("l'identifiant d'une entrée n'est utilisable que par la connexion qui l'a reçu, et jusqu'à sa fermeture", async () => {
    const tools = adapters();
    const s = await start(tools);
    const a = await connect(s.port);
    const b = await connect(s.port);
    const discovered = await discover(a);
    const entry = discovered.entries.find((e) => e.importable && e.tool.name === "api-headers")!;
    const request = JSON.stringify({
      type: "tools.store_secrets",
      requestId: "r1",
      entries: [{ entryId: entry.entryId, toolId: "api" }],
    });
    b.ws.send(request);
    await vi.waitFor(() => expect(b.messages).toHaveLength(1));
    expect(b.messages[0]).toMatchObject({ results: [{ outcome: "unknown_entry" }] });
    expect(tools.credentials.entries.size).toBe(0);
    a.ws.close();
    await vi.waitFor(() => expect(a.ws.readyState).toBe(WebSocket.CLOSED));
    expect(tools.credentials.entries.size).toBe(0);
  });

  it("couples mal formés : error avec le requestId, rien n'est rangé", async () => {
    const tools = adapters();
    const s = await start(tools);
    const a = await connect(s.port);
    a.ws.send(JSON.stringify({ type: "tools.store_secrets", requestId: "r1", entries: [] }));
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    expect(a.messages[0]).toMatchObject({ type: "error", requestId: "r1" });
    expect(tools.credentials.entries.size).toBe(0);
  });
});

describe("sessions des agents après une découverte (#148)", () => {
  it("settingSources reste [] : l'import copie des références, il ne charge jamais la configuration de l'utilisateur", async () => {
    captured.length = 0;
    const s = await start();
    const a = await connect(s.port);
    await discover(a);
    a.ws.send(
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
    await vi.waitFor(() => expect(captured).toHaveLength(1));
    expect(captured[0]!.settingSources).toEqual([]);
  });
});
