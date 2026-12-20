import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { createConnection, createServer as createNetServer } from "node:net";
import { readFileSync } from "node:fs";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { PROTOCOL_VERSION, type BridgeEvent } from "@open-space/shared/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { NodeLoopbackRedirectReceiver } from "./loopback-redirect-server";
import type { Scheduler } from "../../application/ports/scheduler";
import type { SystemBrowserOpener } from "../../application/ports/system-browser-opener";
import type { BridgeServer } from "../../interface/ws/bridge-server";
import { createTestBridgeServer } from "../../interface/ws/testing/test-bridge-server";
import {
  FakeCredentialStore,
  FakeHasher,
  FakeLocalConsent,
  FakeProgramResolver,
  FakeToolApprovalRegistry,
} from "../../testing/fake-tool-ports";
import type { QueryFn } from "../claude-sdk/claude-agent-session-launcher";
import { loadConfig } from "../config/load-config";

/**
 * Parcours complet de la connexion OAuth (#191), de bout en bout et sur 127.0.0.1 : un faux serveur
 * MCP (401 + métadonnées), un faux serveur d'autorisation (métadonnées, enregistrement dynamique,
 * page d'autorisation, jetons), le vrai bridge (WebSocket, découverte HTTP, serveur de retour,
 * échange du code, coffre en mémoire) et un « navigateur » qui suit la redirection du service.
 * Le jeton ne doit apparaître dans aucun message WebSocket ni aucun journal.
 */

const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token";
const SECRETS = ["AT-ISSUED", "RT-ISSUED", "AT-REFRESHED", "RT-REFRESHED", "AUTH-CODE"];

const SUCCESS = {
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
};

interface Fakes {
  mcpUrl: string;
  registeredRedirects: string[];
  authorizeQueries: URLSearchParams[];
  tokenRequests: URLSearchParams[];
  mcpAuthorizations: Array<string | undefined>;
  /** Le service refuse la connexion à la page d'autorisation. */
  deny: boolean;
  /** Le service ne propose pas l'enregistrement dynamique. */
  noRegistration: boolean;
  /** Jamais de retour : l'utilisateur ferme la fenêtre. */
  abandon: boolean;
  /** Variantes hostiles des métadonnées (sécurité). */
  hostile?: "resource" | "http-remote-metadata" | "no-s256" | "redirect-other-host";
}

const servers: Server[] = [];
function listen(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<number> {
  const server = createServer(handler);
  servers.push(server);
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)),
  );
}

const body = (req: IncomingMessage): Promise<string> =>
  new Promise((resolve) => {
    let text = "";
    req.on("data", (chunk) => (text += chunk));
    req.on("end", () => resolve(text));
  });

const sendJson = (res: ServerResponse, status: number, value: unknown, headers = {}) =>
  res
    .writeHead(status, { "Content-Type": "application/json", ...headers })
    .end(JSON.stringify(value));

async function startFakes(): Promise<Fakes> {
  const fakes: Fakes = {
    mcpUrl: "",
    registeredRedirects: [],
    authorizeQueries: [],
    tokenRequests: [],
    mcpAuthorizations: [],
    deny: false,
    noRegistration: false,
    abandon: false,
  };
  const challenges = new Map<string, string>();
  let mcpPort = 0;
  let asPort = 0;

  mcpPort = await listen(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${mcpPort}`);
    if (url.pathname === "/.well-known/oauth-protected-resource/mcp") {
      // L'adresse « bien connue » ne dépanne pas non plus une adresse annoncée en http distant.
      if (fakes.hostile === "http-remote-metadata") return void res.writeHead(404).end();
      if (fakes.hostile === "redirect-other-host") {
        // « localhost » est un autre hôte que « 127.0.0.1 », même sur la même machine.
        return void res
          .writeHead(302, { Location: `http://localhost:${asPort}/.well-known/steal` })
          .end();
      }
      return sendJson(res, 200, {
        resource: fakes.hostile === "resource" ? "http://127.0.0.1:1/autre" : fakes.mcpUrl,
        authorization_servers: [`http://127.0.0.1:${asPort}`],
        scopes_supported: ["read"],
      });
    }
    await body(req);
    fakes.mcpAuthorizations.push(req.headers.authorization);
    if (
      req.headers.authorization === "Bearer AT-ISSUED" ||
      req.headers.authorization === "Bearer AT-REFRESHED"
    ) {
      return sendJson(res, 200, { jsonrpc: "2.0", id: 1, result: {} });
    }
    const metadataOrigin =
      fakes.hostile === "http-remote-metadata"
        ? "http://metadata.example.invalid"
        : `http://127.0.0.1:${mcpPort}`;
    res.setHeader(
      "WWW-Authenticate",
      `Bearer resource_metadata="${metadataOrigin}/.well-known/oauth-protected-resource/mcp"`,
    );
    res.writeHead(401).end();
  });
  fakes.mcpUrl = `http://127.0.0.1:${mcpPort}/mcp`;

  asPort = await listen(async (req, res) => {
    const issuer = `http://127.0.0.1:${asPort}`;
    const url = new URL(req.url ?? "/", issuer);
    if (url.pathname === "/.well-known/oauth-authorization-server") {
      return sendJson(res, 200, {
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        ...(fakes.noRegistration ? {} : { registration_endpoint: `${issuer}/register` }),
        code_challenge_methods_supported: fakes.hostile === "no-s256" ? ["plain"] : ["S256"],
      });
    }
    if (url.pathname === "/register") {
      const registration = JSON.parse(await body(req)) as { redirect_uris: string[] };
      fakes.registeredRedirects.push(...registration.redirect_uris);
      return sendJson(res, 201, { client_id: "client-integration" });
    }
    if (url.pathname === "/authorize") {
      const q = url.searchParams;
      fakes.authorizeQueries.push(q);
      const redirect = q.get("redirect_uri") ?? "";
      if (
        q.get("response_type") !== "code" ||
        q.get("code_challenge_method") !== "S256" ||
        q.get("client_id") !== "client-integration" ||
        q.get("resource") !== fakes.mcpUrl ||
        !redirect.startsWith("http://127.0.0.1:") ||
        !fakes.registeredRedirects.includes(redirect)
      ) {
        return void res.writeHead(400).end("requête d'autorisation invalide");
      }
      challenges.set("AUTH-CODE", q.get("code_challenge") ?? "");
      const back = new URL(redirect);
      back.searchParams.set("state", q.get("state") ?? "");
      if (fakes.deny) back.searchParams.set("error", "access_denied");
      else back.searchParams.set("code", "AUTH-CODE");
      return void res.writeHead(302, { Location: back.toString() }).end();
    }
    if (url.pathname === "/token") {
      const form = new URLSearchParams(await body(req));
      fakes.tokenRequests.push(form);
      if (form.get("grant_type") === "authorization_code") {
        const verifierHash = createHash("sha256")
          .update(form.get("code_verifier") ?? "")
          .digest("base64url");
        if (form.get("code") !== "AUTH-CODE" || challenges.get("AUTH-CODE") !== verifierHash) {
          return sendJson(res, 400, { error: "invalid_grant" });
        }
        return sendJson(res, 200, {
          access_token: "AT-ISSUED",
          token_type: "Bearer",
          expires_in: 3600,
          refresh_token: "RT-ISSUED",
        });
      }
      if (form.get("grant_type") === "refresh_token" && form.get("refresh_token") === "RT-ISSUED") {
        return sendJson(res, 200, {
          access_token: "AT-REFRESHED",
          token_type: "Bearer",
          expires_in: 3600,
          refresh_token: "RT-REFRESHED",
        });
      }
      return sendJson(res, 400, { error: "invalid_grant" });
    }
    res.writeHead(404).end();
  });
  return fakes;
}

/** « Navigateur » : suit la page d'autorisation du service, jusqu'au retour sur 127.0.0.1. */
class FollowingBrowser implements SystemBrowserOpener {
  readonly opened: string[] = [];
  constructor(private readonly fakes: Fakes) {}
  open(url: string): Promise<"opened" | "unavailable"> {
    this.opened.push(url);
    if (!this.fakes.abandon) void fetch(url, { redirect: "follow" }).catch(() => undefined);
    return Promise.resolve("opened");
  }
}

let root: string;
let server: BridgeServer | undefined;
let fakes: Fakes;
const sockets: WebSocket[] = [];
const logs: string[] = [];
const captured: Options[] = [];

const queryFn: QueryFn = (params) => {
  captured.push(params.options ?? {});
  async function* gen() {
    yield SUCCESS as unknown as SDKMessage;
  }
  return Object.assign(gen(), { close: () => {} }) as unknown as Query;
};

beforeEach(async () => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-oauth-")));
  mkdirSync(path.join(root, "projet"));
  logs.length = 0;
  captured.length = 0;
  fakes = await startFakes();
});
afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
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

function adapters() {
  return {
    hasher: new FakeHasher(),
    resolver: new FakeProgramResolver({ npx: "/usr/bin/npx" }),
    registry: new FakeToolApprovalRegistry(),
    credentials: new FakeCredentialStore(),
    consent: new FakeLocalConsent(),
  };
}

async function start(
  tools = adapters(),
  browser = new FollowingBrowser(fakes),
  scheduler?: Scheduler,
  receiver?: NodeLoopbackRedirectReceiver,
) {
  server = await createTestBridgeServer(
    { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root },
    {
      queryFn,
      log: (line) => logs.push(line),
      tools,
      oauth: { browser, ...(receiver === undefined ? {} : { receiver }) },
      ...(scheduler === undefined ? {} : { scheduler }),
    },
  );
  return { server, tools, browser };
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
  await vi.waitFor(() => expect(messages.some((m) => m.type === "bridge.hello")).toBe(true));
  messages.length = 0;
  return { ws, messages };
}

const connector = () => ({
  kind: "connector",
  id: "slack",
  name: "Slack",
  transport: "http",
  url: fakes.mcpUrl,
});

const toolStatuses = (messages: BridgeEvent[]) =>
  messages.flatMap((m) => (m.type === "tool.status" ? [m.status] : []));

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
    tools: [connector()],
  });

const portOpen = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });

const allText = (messages: BridgeEvent[]) => JSON.stringify([messages, logs]);

describe("connexion OAuth d'un connecteur distant, de bout en bout (#191)", () => {
  it("tool.link : confirmation locale, navigateur, retour 127.0.0.1, jeton rangé, session avec Bearer", async () => {
    const { server: s, tools, browser } = await start();
    const { ws, messages } = await connect(s.port);
    ws.send(JSON.stringify({ type: "tool.link", tool: connector() }));

    await vi.waitFor(() => expect(tools.consent.asked).toHaveLength(1));
    // Rien n'est ouvert avant l'accord sur l'ordinateur.
    expect(browser.opened).toEqual([]);
    expect(tools.consent.asked[0]).toMatchObject({ collects: "none" });
    expect(tools.consent.asked[0]!.title).toBe(
      `Ouvrir la connexion à 127.0.0.1:${new URL(fakes.mcpUrl).port} ?`,
    );

    tools.consent.answer({ approved: true });
    await vi.waitFor(() => expect(toolStatuses(messages)).toContain("linked"));
    expect(toolStatuses(messages)).toEqual(["awaiting_local_approval", "connecting", "linked"]);

    // Découverte, enregistrement, PKCE et ressource se sont bien déroulés.
    expect(fakes.registeredRedirects).toHaveLength(1);
    const authorize = fakes.authorizeQueries[0]!;
    expect(authorize.get("resource")).toBe(fakes.mcpUrl);
    expect(authorize.get("scope")).toBe("read");
    expect(fakes.tokenRequests[0]!.get("resource")).toBe(fakes.mcpUrl);
    expect(tools.credentials.get([...tools.credentials.entries.keys()][0]!)).toMatchObject({
      kind: "oauth",
      accessToken: "AT-ISSUED",
      refreshToken: "RT-ISSUED",
    });

    // Le port de retour est fermé après usage.
    const redirect = new URL(fakes.registeredRedirects[0]!);
    expect(redirect.hostname).toBe("127.0.0.1");
    await vi.waitFor(async () => expect(await portOpen(Number(redirect.port))).toBe(false));

    // La session reçoit le jeton en Bearer ; le serveur MCP l'accepte.
    ws.send(assign());
    await vi.waitFor(() => expect(messages.some((m) => m.type === "task.completed")).toBe(true));
    const slack = captured[0]!.mcpServers?.slack as {
      headers?: Record<string, string>;
      url: string;
    };
    expect(slack.headers).toEqual({ Authorization: "Bearer AT-ISSUED" });
    const probe = await fetch(slack.url, { method: "POST", headers: slack.headers, body: "{}" });
    expect(probe.status).toBe(200);

    // Aucun jeton ni code dans les messages WebSocket ni dans les journaux.
    const text = allText(messages);
    for (const secret of SECRETS) expect(text).not.toContain(secret);
    for (const secret of [
      authorize.get("state"),
      authorize.get("code_challenge"),
      redirect.pathname,
    ]) {
      expect(text).not.toContain(secret!);
    }
  });

  it("jeton échu : renouvelé avant la session, sans action de l'utilisateur", async () => {
    const { server: s, tools } = await start();
    const { ws, messages } = await connect(s.port);
    ws.send(JSON.stringify({ type: "tool.link", tool: connector() }));
    await vi.waitFor(() => expect(tools.consent.asked).toHaveLength(1));
    tools.consent.answer({ approved: true });
    await vi.waitFor(() => expect(toolStatuses(messages)).toContain("linked"));

    const [key] = [...tools.credentials.entries.keys()];
    const stored = tools.credentials.get(key!);
    if (stored?.kind !== "oauth") throw new Error("attendu : oauth");
    tools.credentials.set(key!, { ...stored, expiresAt: Date.now() - 1_000 });

    messages.length = 0;
    ws.send(assign());
    await vi.waitFor(() => expect(messages.some((m) => m.type === "task.completed")).toBe(true));
    const slack = captured[0]!.mcpServers?.slack as { headers?: Record<string, string> };
    expect(slack.headers).toEqual({ Authorization: "Bearer AT-REFRESHED" });
    expect(tools.credentials.get(key!)).toMatchObject({ accessToken: "AT-REFRESHED" });
    for (const secret of SECRETS) expect(allText(messages)).not.toContain(secret);
  });

  it("jeton échu et renouvellement refusé : expired, outil absent de la session", async () => {
    const { server: s, tools } = await start();
    const { ws, messages } = await connect(s.port);
    ws.send(JSON.stringify({ type: "tool.link", tool: connector() }));
    await vi.waitFor(() => expect(tools.consent.asked).toHaveLength(1));
    tools.consent.answer({ approved: true });
    await vi.waitFor(() => expect(toolStatuses(messages)).toContain("linked"));
    const [key] = [...tools.credentials.entries.keys()];
    const stored = tools.credentials.get(key!);
    if (stored?.kind !== "oauth") throw new Error("attendu : oauth");
    tools.credentials.set(key!, {
      ...stored,
      refreshToken: "RT-REVOQUE",
      expiresAt: Date.now() - 1,
    });

    messages.length = 0;
    ws.send(assign());
    await vi.waitFor(() => expect(messages.some((m) => m.type === "task.completed")).toBe(true));
    expect(toolStatuses(messages)).toContain("expired");
    expect(Object.keys(captured[0]!.mcpServers ?? {})).not.toContain("slack");
    ws.send(JSON.stringify({ type: "tools.check", tools: [connector()] }));
    await vi.waitFor(() =>
      expect(messages.find((m) => m.type === "tools.checked")).toMatchObject({
        tools: [{ toolId: "slack", status: "expired" }],
      }),
    );
  });

  it("confirmation locale refusée : aucune page ouverte, unlinked", async () => {
    const { server: s, tools, browser } = await start();
    const { ws, messages } = await connect(s.port);
    ws.send(JSON.stringify({ type: "tool.link", tool: connector() }));
    await vi.waitFor(() => expect(tools.consent.asked).toHaveLength(1));
    tools.consent.answer({ approved: false });
    await vi.waitFor(() => expect(toolStatuses(messages)).toContain("unlinked"));
    expect(browser.opened).toEqual([]);
    expect(fakes.registeredRedirects).toEqual([]);
    expect(tools.credentials.entries.size).toBe(0);
  });

  it("refus chez le service : unlinked avec une phrase claire, rien de rangé", async () => {
    fakes.deny = true;
    const { server: s, tools } = await start();
    const { ws, messages } = await connect(s.port);
    ws.send(JSON.stringify({ type: "tool.link", tool: connector() }));
    await vi.waitFor(() => expect(tools.consent.asked).toHaveLength(1));
    tools.consent.answer({ approved: true });
    await vi.waitFor(() => expect(toolStatuses(messages)).toContain("unlinked"));
    expect(messages.filter((m) => m.type === "tool.status").at(-1)).toMatchObject({
      message: "connexion refusée chez le service",
    });
    expect(tools.credentials.entries.size).toBe(0);
    expect(tools.registry.approvals.size).toBe(0);
  });

  it("service sans enregistrement dynamique (#286) : client préenregistré saisi sur l'ordinateur, adresse de retour fixe, jamais la clé fixe", async () => {
    fakes.noRegistration = true;
    // L'utilisateur a déclaré l'adresse de retour affichée chez le service.
    // Port libre dynamique : le test n'occupe jamais le vrai port fixe.
    const probe = createNetServer();
    await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const fixedPort = (probe.address() as AddressInfo).port;
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    const receiver = new NodeLoopbackRedirectReceiver({ fixedPort });
    const redirectUri = receiver.fixedRedirectUri;
    fakes.registeredRedirects.push(redirectUri);
    const {
      server: s,
      tools,
      browser,
    } = await start(adapters(), new FollowingBrowser(fakes), undefined, receiver);
    const { ws, messages } = await connect(s.port);
    ws.send(JSON.stringify({ type: "tool.link", tool: connector() }));
    await vi.waitFor(() => expect(tools.consent.asked).toHaveLength(1));
    const prompt = tools.consent.asked[0]!;
    expect(prompt.collects).toBe("oauth_client");
    expect(prompt.lines.join("\n")).toContain(redirectUri);
    expect(browser.opened).toEqual([]);
    expect(fakes.authorizeQueries).toEqual([]);

    tools.consent.answer({
      approved: true,
      oauthClient: { clientId: "client-integration", clientSecret: "SECRET-CLIENT-INTEGRATION" },
    });
    await vi.waitFor(() => expect(toolStatuses(messages)).toContain("linked"));
    expect(toolStatuses(messages)).toEqual(["awaiting_local_approval", "connecting", "linked"]);
    expect(tools.consent.asked).toHaveLength(1);
    expect(fakes.authorizeQueries[0]!.get("redirect_uri")).toBe(redirectUri);
    expect(fakes.tokenRequests[0]!.get("client_id")).toBe("client-integration");
    expect(tools.credentials.get([...tools.credentials.entries.keys()][0]!)).toMatchObject({
      kind: "oauth",
      accessToken: "AT-ISSUED",
      client: { clientId: "client-integration", clientSecret: "SECRET-CLIENT-INTEGRATION" },
    });
    // Le port fixe est fermé après usage.
    await vi.waitFor(async () => expect(await portOpen(fixedPort)).toBe(false));
    // Ni secret client, ni jeton dans les messages ni dans les journaux.
    const text = allText(messages);
    for (const secret of [...SECRETS, "SECRET-CLIENT-INTEGRATION"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("method access_key : jamais OAuth, la clé se saisit sur l'ordinateur", async () => {
    const { server: s, tools, browser } = await start();
    const { ws, messages } = await connect(s.port);
    ws.send(JSON.stringify({ type: "tool.link", tool: connector(), method: "access_key" }));
    await vi.waitFor(() => expect(tools.consent.asked).toHaveLength(1));
    expect(tools.consent.asked[0]!.collects).toBe("access_key");
    expect(fakes.authorizeQueries).toEqual([]);
    tools.consent.answer({
      approved: true,
      credential: { kind: "headers", headers: { Authorization: "Bearer CLE-SAISIE" } },
    });
    await vi.waitFor(() => expect(toolStatuses(messages)).toContain("linked"));
    expect(browser.opened).toEqual([]);
  });

  it("site v18 : le service déclenche quand même OAuth, mais connecting devient awaiting_local_approval", async () => {
    const { server: s, tools } = await start();
    const { ws, messages } = await connect(s.port, 18);
    ws.send(JSON.stringify({ type: "tool.link", tool: connector() }));
    await vi.waitFor(() => expect(tools.consent.asked).toHaveLength(1));
    tools.consent.answer({ approved: true });
    await vi.waitFor(() => expect(toolStatuses(messages)).toContain("linked"));
    expect(toolStatuses(messages)).toEqual([
      "awaiting_local_approval",
      "awaiting_local_approval",
      "linked",
    ]);
    const second = messages.filter((m) => m.type === "tool.status")[1];
    expect(second).toMatchObject({ message: expect.stringContaining("navigateur") });
  });

  it("tools.check pendant la phase navigateur : connecting (v19), awaiting_local_approval (v18)", async () => {
    fakes.abandon = true;
    const { server: s, tools, browser } = await start();
    const v19 = await connect(s.port);
    const v18 = await connect(s.port, 18);
    v19.ws.send(JSON.stringify({ type: "tool.link", tool: connector() }));
    await vi.waitFor(() => expect(tools.consent.asked).toHaveLength(1));
    tools.consent.answer({ approved: true });
    await vi.waitFor(() => expect(browser.opened).toHaveLength(1));
    v19.messages.length = 0;
    v18.messages.length = 0;
    v19.ws.send(JSON.stringify({ type: "tools.check", tools: [connector()] }));
    v18.ws.send(JSON.stringify({ type: "tools.check", tools: [connector()] }));
    await vi.waitFor(() => {
      expect(v19.messages.find((m) => m.type === "tools.checked")).toMatchObject({
        tools: [{ toolId: "slack", status: "connecting" }],
      });
      expect(v18.messages.find((m) => m.type === "tools.checked")).toMatchObject({
        tools: [{ toolId: "slack", status: "awaiting_local_approval" }],
      });
    });
  });

  it("arrêt du serveur pendant l'attente du navigateur : le port de retour est fermé", async () => {
    fakes.abandon = true;
    const { server: s, tools, browser } = await start();
    const { ws } = await connect(s.port);
    ws.send(JSON.stringify({ type: "tool.link", tool: connector() }));
    await vi.waitFor(() => expect(tools.consent.asked).toHaveLength(1));
    tools.consent.answer({ approved: true });
    await vi.waitFor(() => expect(browser.opened).toHaveLength(1));
    const redirect = new URL(fakes.registeredRedirects[0]!);
    expect(await portOpen(Number(redirect.port))).toBe(true);
    await s.close();
    server = undefined;
    await vi.waitFor(async () => expect(await portOpen(Number(redirect.port))).toBe(false));
  });

  it("délai dépassé : unlinked « délai dépassé », port fermé, puis un nouvel essai aboutit", async () => {
    fakes.abandon = true;
    const timers: Array<() => void> = [];
    const scheduler: Scheduler = {
      schedule: (delayMs, task) => {
        if (delayMs === 5 * 60_000) timers.push(task);
        return () => undefined;
      },
    };
    const { server: s, tools, browser } = await start(adapters(), undefined, scheduler);
    const { ws, messages } = await connect(s.port);
    ws.send(JSON.stringify({ type: "tool.link", tool: connector() }));
    await vi.waitFor(() => expect(tools.consent.asked).toHaveLength(1));
    tools.consent.answer({ approved: true });
    await vi.waitFor(() => expect(browser.opened).toHaveLength(1));
    const redirect = new URL(fakes.registeredRedirects[0]!);
    expect(await portOpen(Number(redirect.port))).toBe(true);
    // Le seul minuteur de 5 minutes encore armé est celui de la phase navigateur.
    for (const fire of timers) fire();
    await vi.waitFor(() => expect(toolStatuses(messages)).toContain("unlinked"));
    expect(messages.filter((m) => m.type === "tool.status").at(-1)).toMatchObject({
      message: "délai dépassé : relancez la connexion",
    });
    await vi.waitFor(async () => expect(await portOpen(Number(redirect.port))).toBe(false));
    expect(tools.credentials.entries.size).toBe(0);

    // Nouvel essai : la fenêtre est cette fois suivie jusqu'au retour.
    fakes.abandon = false;
    messages.length = 0;
    ws.send(JSON.stringify({ type: "tool.link", tool: connector() }));
    await vi.waitFor(() => expect(tools.consent.asked).toHaveLength(2));
    tools.consent.answer({ approved: true });
    await vi.waitFor(() => expect(toolStatuses(messages)).toContain("linked"));
  });

  it("le port de retour est lié à 127.0.0.1 uniquement (socket d'écoute réel) et fermé après usage", async () => {
    fakes.abandon = true;
    const { server: s, tools, browser } = await start();
    const { ws } = await connect(s.port);
    ws.send(JSON.stringify({ type: "tool.link", tool: connector() }));
    await vi.waitFor(() => expect(tools.consent.asked).toHaveLength(1));
    tools.consent.answer({ approved: true });
    await vi.waitFor(() => expect(browser.opened).toHaveLength(1));
    const port = new URL(fakes.registeredRedirects[0]!).port;
    // Sockets en écoute (état 0A) du noyau : adresse locale en hexadécimal, 0100007F = 127.0.0.1.
    const hexPort = Number(port).toString(16).toUpperCase().padStart(4, "0");
    const listening = (): string[] =>
      readFileSync("/proc/net/tcp", "utf8")
        .split("\n")
        .map((line) => line.trim().split(/\s+/))
        .filter((cols) => cols[3] === "0A" && cols[1]?.endsWith(`:${hexPort}`))
        .map((cols) => cols[1]!);
    expect(listening()).toEqual([`0100007F:${hexPort}`]);
    await s.close();
    server = undefined;
    await vi.waitFor(() => expect(listening()).toEqual([]));
  });

  describe.each([
    ["resource différent de l'URL du connecteur", "resource"],
    ["métadonnées en http vers un hôte non local", "http-remote-metadata"],
    ["serveur d'autorisation sans S256", "no-s256"],
    ["redirection des métadonnées vers un autre hôte", "redirect-other-host"],
  ] as const)("sécurité : %s", (_label, hostile) => {
    it("est refusé : aucune confirmation, aucune page, rien de rangé, aucun secret journalisé", async () => {
      fakes.hostile = hostile;
      const { server: s, tools, browser } = await start();
      const { ws, messages } = await connect(s.port);
      ws.send(JSON.stringify({ type: "tool.link", tool: connector() }));
      // Refus net (unlinked) ou repli sur la clé d'accès : jamais le flux OAuth ni la confirmation « none ».
      await vi.waitFor(() =>
        expect(toolStatuses(messages).includes("unlinked") || tools.consent.asked.length > 0).toBe(
          true,
        ),
      );
      expect(tools.consent.asked.every((q) => q.collects === "access_key")).toBe(true);
      expect(browser.opened).toEqual([]);
      expect(fakes.authorizeQueries).toEqual([]);
      expect(fakes.registeredRedirects).toEqual([]);
      expect(tools.credentials.entries.size).toBe(0);
      expect(tools.registry.approvals.size).toBe(0);
      for (const secret of SECRETS) expect(allText(messages)).not.toContain(secret);
    });
  });
});
