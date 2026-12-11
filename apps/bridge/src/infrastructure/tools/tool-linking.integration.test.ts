import { spawn } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Options, Query } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeBrowserInstaller, FakeBrowserLocator } from "../../testing/fake-browser-ports";
import { createToolCore, type ToolCore } from "../../application/tool-core";
import type { ToolRef } from "../../domain/tools/tool-ref";
import { FakeLocalConsent } from "../../testing/fake-tool-ports";
import { FakeClock } from "../../testing/fake-clock";
import { FakeLogger } from "../../testing/fake-logger";
import {
  FakeLoopbackRedirectReceiver,
  FakeMcpAuthDiscovery,
  FakeOAuthClientRegistrar,
  FakeOAuthSecrets,
  FakeSystemBrowserOpener,
  FakeTokenExchanger,
} from "../../testing/fake-oauth-ports";
import { ManualScheduler } from "../../testing/manual-scheduler";
import { RecordingEventPublisher } from "../../testing/recording-event-publisher";
import {
  ClaudeAgentSessionLauncher,
  type QueryFn,
} from "../claude-sdk/claude-agent-session-launcher";
import { NodeWorkspaceFileSystem } from "../fs/node-workspace-file-system";
import { NodeHasher } from "../system/node-hasher";
import { FileCredentialStore } from "./file-credential-store";
import { FileToolApprovalRegistry } from "./file-tool-approval-registry";
import { PathProgramResolver } from "./path-program-resolver";

/**
 * Essai réel de la liaison d'un connecteur `stdio` : vrais adapters (PATH, SHA-256, fichiers 0600,
 * coffre, système de fichiers), faux consentement local ; les options du SDK produites sont ensuite
 * EXÉCUTÉES telles quelles (sans shell) contre un petit serveur MCP de test. L'API Claude n'est pas
 * appelée.
 */

const SECRET = "SUPER-SECRET-VALUE-123";
// Serveur MCP minimal sur stdio : répond à `initialize` ; sa version dit si le secret d'env est reçu.
const SERVER = `
import readline from "node:readline";
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const request = JSON.parse(line);
  if (request.method !== "initialize") return;
  const version = process.env.GITHUB_TOKEN === ${JSON.stringify(SECRET)} ? "secret-recu" : "sans-secret";
  process.stdout.write(JSON.stringify({
    jsonrpc: "2.0", id: request.id,
    result: { protocolVersion: "2025-03-26", capabilities: {}, serverInfo: { name: "test", version } },
  }) + "\\n");
  process.exit(0);
});
`;

let root: string;
let core: ToolCore;
let consent: FakeLocalConsent;
let publisher: RecordingEventPublisher;
let script: string;
let pluginsRoot: string;

beforeEach(async () => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-link-")));
  script = path.join(root, "serveur-mcp.mjs");
  writeFileSync(script, SERVER);
  pluginsRoot = path.join(root, "plugins");
  mkdirSync(path.join(pluginsRoot, "acme", "outils"), { recursive: true });
  consent = new FakeLocalConsent();
  publisher = new RecordingEventPublisher();
  core = createToolCore({
    fs: new NodeWorkspaceFileSystem(),
    hasher: new NodeHasher(),
    resolver: new PathProgramResolver(path.dirname(process.execPath)),
    registry: new FileToolApprovalRegistry(path.join(root, "data", "approvals.json")),
    credentials: await FileCredentialStore.open({
      file: path.join(root, "data", "credentials.json"),
      keyProvider: {
        getKey: async () => Buffer.alloc(32, 3),
        getOrCreateKey: async () => Buffer.alloc(32, 3),
      },
      warn: () => {},
    }),
    consent,
    locator: new FakeBrowserLocator(null),
    installer: new FakeBrowserInstaller(new FakeBrowserLocator(null)),
    publisher,
    logger: new FakeLogger(),
    pluginsRoot,
    clock: new FakeClock(),
    scheduler: new ManualScheduler(),
    oauth: {
      discovery: new FakeMcpAuthDiscovery(),
      registrar: new FakeOAuthClientRegistrar(),
      receiver: new FakeLoopbackRedirectReceiver(),
      browser: new FakeSystemBrowserOpener(),
      tokens: new FakeTokenExchanger(),
      secrets: new FakeOAuthSecrets(),
    },
  });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const connector = (): ToolRef => ({
  kind: "connector",
  id: "github",
  name: "GitHub",
  transport: "stdio",
  command: `node ${script}`,
});

function sdkOptions(request: Parameters<ClaudeAgentSessionLauncher["launch"]>[0]): Options {
  let captured: Options = {};
  const queryFn: QueryFn = (params) => {
    captured = params.options ?? {};
    return Object.assign((async function* () {})(), { close: () => {} }) as unknown as Query;
  };
  new ClaudeAgentSessionLauncher(queryFn).launch(
    request,
    {
      guard: async () => ({ decision: "none" }),
      askPermission: async () => ({ behavior: "allow" }),
      recordVerdict: () => ({ accepted: true }),
      declareDeliverable: () => ({ accepted: true }),
      reportMcpServers: () => {},
      runBrowserTool: async () => ({ ok: false, message: "" }),
    },
    new AbortController().signal,
  );
  return captured;
}

const request = (selection: ReturnType<ToolCore["selectSessionTools"]["execute"]>) => ({
  spec: {
    agentId: "a1",
    systemPrompt: "",
    model: "",
    allowedTools: [],
    toolApproval: "ask_always" as const,
    workingDirectory: "projet",
  },
  prompt: "go",
  stepKind: "work" as const,
  cwd: root,
  tools: selection.loaded.map((tool) => tool.launch),
  unavailableTools: selection.unavailable,
  browser: false,
});

/** Lance la config produite SANS shell et lit la réponse à `initialize`. */
function runServer(config: { command: string; args?: string[]; env?: Record<string, string> }) {
  return new Promise<{ name: string; version: string }>((resolve, reject) => {
    const child = spawn(config.command, config.args ?? [], {
      shell: false,
      env: { ...process.env, ...config.env },
      stdio: ["pipe", "pipe", "inherit"],
    });
    let out = "";
    child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString("utf8")));
    child.on("error", reject);
    child.on("close", () => {
      try {
        resolve(
          (JSON.parse(out.trim()) as { result: { serverInfo: { name: string; version: string } } })
            .result.serverInfo,
        );
      } catch (err) {
        reject(err);
      }
    });
    child.stdin.write(
      `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })}\n`,
    );
  });
}

describe("liaison d'un connecteur stdio (essai réel)", () => {
  it("non relié : jamais chargé ; relié après accord local : options du SDK correctes et serveur lancé sans shell", async () => {
    // 1. Avant liaison : la session démarre sans l'outil.
    const before = core.selectSessionTools.execute([connector()]);
    expect(before.loaded).toEqual([]);
    expect(Object.keys(sdkOptions(request(before)).mcpServers ?? {})).toEqual([
      "open_space_deliverables",
    ]);

    // 2. Demande de liaison, accord local avec une variable secrète masquée.
    core.linkTool.execute(connector(), "http://localhost:3000");
    expect(consent.asked[0]!.lines.join("\n")).toContain(
      process.execPath.split(path.sep).join(path.sep),
    );
    consent.answer({ approved: true, credential: { kind: "env", env: { GITHUB_TOKEN: SECRET } } });
    await vi.waitFor(() =>
      expect(publisher.ofKind("ToolStatusChanged").at(-1)!.report.status).toBe("linked"),
    );

    // 3. Les autorisations et le coffre sont des fichiers 0600 sans secret en clair.
    const approvals = readFileSync(path.join(root, "data", "approvals.json"), "utf8");
    expect(approvals).not.toContain(SECRET);
    expect(readFileSync(path.join(root, "data", "credentials.json"), "utf8")).not.toContain(SECRET);

    // 4. Session suivante : options du SDK.
    const selection = core.selectSessionTools.execute([connector()]);
    const options = sdkOptions(request(selection));
    expect(options.strictMcpConfig).toBe(true);
    expect(options.settingSources).toEqual([]);
    const server = (
      options.mcpServers as Record<
        string,
        { command: string; args: string[]; env: Record<string, string> }
      >
    ).github!;
    expect(path.isAbsolute(server.command)).toBe(true);
    expect(server.command).toBe(path.join(path.dirname(process.execPath), "node"));
    expect(server.args).toEqual([script]);
    expect(server.env).toEqual({ GITHUB_TOKEN: SECRET });

    // 5. La configuration produite est exécutable telle quelle, sans shell, et reçoit le secret.
    expect(await runServer(server)).toEqual({ name: "test", version: "secret-recu" });

    // 6. Le secret n'apparaît dans aucun événement diffusé.
    expect(JSON.stringify(publisher.events)).not.toContain(SECRET);
  });

  it("changer la commande invalide l'autorisation (changed) et la clé n'est pas servie", async () => {
    core.linkTool.execute(connector(), "http://localhost:3000");
    consent.answer({ approved: true, credential: { kind: "env", env: { GITHUB_TOKEN: SECRET } } });
    await vi.waitFor(() =>
      expect(core.selectSessionTools.execute([connector()]).loaded).toHaveLength(1),
    );

    const modified = { ...connector(), command: `node ${script} --autre` } as ToolRef;
    const selection = core.selectSessionTools.execute([modified]);
    expect(selection.loaded).toEqual([]);
    expect(selection.unavailable).toEqual([{ toolId: "github", status: "changed" }]);
  });

  it("plugin : un lien symbolique qui sort du dossier des plugins est refusé", () => {
    const dehors = path.join(root, "dehors");
    mkdirSync(dehors);
    symlinkSync(dehors, path.join(pluginsRoot, "lien"));
    const report = core.checkTools.execute([
      { kind: "plugin", id: "evil", name: "E", path: "lien" },
      { kind: "plugin", id: "ok", name: "O", path: "acme/outils" },
      { kind: "plugin", id: "remonte", name: "R", path: "acme/../../dehors" },
    ]);
    expect(report.map((r) => `${r.toolId}:${r.status}`)).toEqual([
      "evil:invalid",
      "ok:unlinked",
      "remonte:invalid",
    ]);
  });
});
