import {
  BRIDGE_CLOSE_CODES,
  HANDSHAKE_TIMEOUT_MS,
  PROTOCOL_VERSION,
  type BridgeEvent,
} from "@open-space/shared/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { loadConfig } from "../../infrastructure/config/load-config";
import { CryptoPairingSecrets } from "../../infrastructure/system/crypto-pairing-secrets";
import { createTestBridgeServer as createBridgeServer } from "./testing/test-bridge-server";
import type { BridgeServer } from "./bridge-server";

// `generateToken` et `tokensMatch` (ex-exports de server.ts) vivent désormais dans l'adapter de secrets.
const secrets = new CryptoPairingSecrets();
const generateToken = () => secrets.generateToken();
const tokensMatch = (expected: string, received: string) => secrets.matches(expected, received);

const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token";

let server: BridgeServer | undefined;
const sockets: WebSocket[] = [];

async function start(): Promise<BridgeServer> {
  server = await createBridgeServer({ ...loadConfig({}), port: 0, token: TOKEN });
  return server;
}

/** Ouvre une connexion et collecte messages et fermeture. */
function connect(port: number, origin: string | undefined = ORIGIN) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, origin === undefined ? {} : { origin });
  sockets.push(ws);
  const messages: BridgeEvent[] = [];
  ws.on("message", (data) => messages.push(JSON.parse(data.toString()) as BridgeEvent));
  const opened = new Promise<void>((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  const closed = new Promise<number>((resolve) => ws.once("close", (code) => resolve(code)));
  const nextMessage = () =>
    new Promise<BridgeEvent>((resolve) => {
      if (messages.length > 0) return resolve(messages.shift()!);
      ws.once("message", () => resolve(messages.shift()!));
    });
  return { ws, messages, opened, closed, nextMessage };
}

const hello = (token = TOKEN, protocolVersion = PROTOCOL_VERSION) =>
  JSON.stringify({ type: "app.hello", protocolVersion, token });

afterEach(async () => {
  vi.useRealTimers();
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
});

describe("createBridgeServer", () => {
  it("utilise le token fixé et écoute un port éphémère", async () => {
    const s = await start();
    expect(s.token).toBe(TOKEN);
    expect(s.port).toBeGreaterThan(0);
  });

  it("génère un token si aucun n'est fourni", async () => {
    server = await createBridgeServer({ ...loadConfig({}), port: 0 });
    expect(server.token.length).toBeGreaterThanOrEqual(43);
  });

  it("n'écoute que sur 127.0.0.1", async () => {
    const s = await start();
    expect(s.host).toBe("127.0.0.1");
  });

  it("bon token : répond bridge.hello", async () => {
    const s = await start();
    const c = connect(s.port);
    await c.opened;
    c.ws.send(hello());
    expect(await c.nextMessage()).toMatchObject({
      type: "bridge.hello",
      protocolVersion: PROTOCOL_VERSION,
    });
    // Juste après bridge.hello : l'instantané des sessions (bridge vide ici).
    expect(await c.nextMessage()).toEqual({
      type: "bridge.snapshot",
      capacity: loadConfig({}).maxConcurrentAgents,
      running: [],
      finished: [],
    });
  });

  it("mauvais token : bridge.rejected invalid_token puis close 4001", async () => {
    const s = await start();
    const c = connect(s.port);
    await c.opened;
    c.ws.send(hello("faux"));
    expect(await c.nextMessage()).toEqual({
      type: "bridge.rejected",
      reason: "invalid_token",
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(await c.closed).toBe(BRIDGE_CLOSE_CODES.invalid_token);
  });

  it("mauvaise version de protocole : close 4002", async () => {
    const s = await start();
    const c = connect(s.port);
    await c.opened;
    c.ws.send(hello(TOKEN, PROTOCOL_VERSION + 1));
    expect(await c.nextMessage()).toMatchObject({
      type: "bridge.rejected",
      reason: "protocol_mismatch",
    });
    expect(await c.closed).toBe(4002);
  });

  it("ne révèle rien avant authentification", async () => {
    const s = await start();
    const c = connect(s.port);
    await c.opened;
    c.ws.send(hello("faux"));
    await c.closed;
    expect(c.messages.every((m) => m.type === "bridge.rejected")).toBe(true);
  });

  it("Origin non autorisée : 403 à l'upgrade", async () => {
    const s = await start();
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}`, { origin: "https://evil.example" });
    sockets.push(ws);
    const status = await new Promise<number>((resolve, reject) => {
      ws.once("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0));
      ws.once("open", () => reject(new Error("connexion ouverte à tort")));
      ws.once("error", () => undefined);
    });
    expect(status).toBe(403);
  });

  it("sans en-tête Origin : refus 403", async () => {
    const s = await start();
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}`);
    sockets.push(ws);
    const status = await new Promise<number>((resolve, reject) => {
      ws.once("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0));
      ws.once("open", () => reject(new Error("connexion ouverte à tort")));
      ws.once("error", () => undefined);
    });
    expect(status).toBe(403);
  });

  it("accepte une Origin ajoutée à la configuration", async () => {
    server = await createBridgeServer({
      ...loadConfig({ OPEN_SPACE_ALLOWED_ORIGINS: "https://open-space.vercel.app" }),
      port: 0,
      token: TOKEN,
    });
    const c = connect(server.port, "https://open-space.vercel.app");
    await c.opened;
    c.ws.send(hello());
    expect((await c.nextMessage()).type).toBe("bridge.hello");
  });

  it("commande avant hello : close 4004", async () => {
    const s = await start();
    const c = connect(s.port);
    await c.opened;
    c.ws.send(JSON.stringify({ type: "agent.interrupt", agentId: "a" }));
    expect(await c.nextMessage()).toMatchObject({
      type: "bridge.rejected",
      reason: "invalid_message",
    });
    expect(await c.closed).toBe(4004);
  });

  it("JSON cassé avant hello : close 4004", async () => {
    const s = await start();
    const c = connect(s.port);
    await c.opened;
    c.ws.send("{cassé");
    expect(await c.closed).toBe(4004);
  });

  it("message binaire avant hello : close 4004", async () => {
    const s = await start();
    const c = connect(s.port);
    await c.opened;
    c.ws.send(Buffer.from([1, 2, 3]));
    expect(await c.closed).toBe(4004);
  });

  it("timeout de handshake : close 4003 effectivement émis", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const s = await start();
    const c = connect(s.port);
    await vi.waitFor(() => expect(c.ws.readyState).toBe(WebSocket.OPEN), { interval: 5 });
    vi.advanceTimersByTime(HANDSHAKE_TIMEOUT_MS + 1);
    vi.useRealTimers();
    expect(await c.nextMessage()).toMatchObject({
      type: "bridge.rejected",
      reason: "handshake_timeout",
    });
    expect(await c.closed).toBe(4003);
  });

  it("après authentification : commande invalide -> error, session conservée", async () => {
    const s = await start();
    const c = connect(s.port);
    await c.opened;
    c.ws.send(hello());
    // bridge.hello, bridge.snapshot puis claude.usage.
    await c.nextMessage();
    await c.nextMessage();
    await c.nextMessage();
    c.ws.send("{cassé");
    expect(await c.nextMessage()).toMatchObject({ type: "error" });
    c.ws.send(hello());
    expect(await c.nextMessage()).toMatchObject({ type: "error", message: "déjà authentifié" });
    expect(c.ws.readyState).toBe(WebSocket.OPEN);
  });

  it("broadcast n'atteint que les sessions authentifiées", async () => {
    const s = await start();
    const authed = connect(s.port);
    const anonymous = connect(s.port);
    await Promise.all([authed.opened, anonymous.opened]);
    authed.ws.send(hello());
    // bridge.hello, bridge.snapshot puis claude.usage.
    await authed.nextMessage();
    await authed.nextMessage();
    await authed.nextMessage();

    const event = {
      type: "agent.message",
      agentId: "a1",
      taskId: "t1",
      text: "salut",
      truncated: false,
    } as const;
    s.broadcast(event);
    expect(await authed.nextMessage()).toEqual(event);
    // Laisse le temps à un envoi erroné d'arriver.
    await new Promise((r) => setTimeout(r, 50));
    expect(anonymous.messages).toEqual([]);
  });

  it("close() ferme les connexions et libère le port", async () => {
    const s = await start();
    const c = connect(s.port);
    await c.opened;
    await s.close();
    await c.closed;
    server = undefined;
  });
});

describe("tokens", () => {
  it("generateToken produit des tokens distincts et longs", () => {
    const a = generateToken();
    expect(a).not.toBe(generateToken());
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("tokensMatch compare exactement", () => {
    expect(tokensMatch("abc", "abc")).toBe(true);
    expect(tokensMatch("abc", "abd")).toBe(false);
    expect(tokensMatch("abc", "abcd")).toBe(false);
    expect(tokensMatch("abc", "")).toBe(false);
  });
});
