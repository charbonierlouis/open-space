import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  BRIDGE_CLOSE_CODES,
  PROTOCOL_VERSION,
  type BridgeEvent,
} from "@open-space/shared/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import type { PairingCodeDisplay } from "../../application/ports/pairing-code-display";
import type { IssuedPairingCode } from "../../domain/connection/pairing-desk";
import { loadConfig } from "../../infrastructure/config/load-config";
import { CryptoPairingSecrets } from "../../infrastructure/system/crypto-pairing-secrets";
import type { BridgeServer } from "./bridge-server";
import { createTestBridgeServer } from "./testing/test-bridge-server";

const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token-secret";

/** Codes successifs `AAAAA1`, `AAAAA2`… : prévisibles, et distincts à chaque rotation. */
class SequenceSecrets extends CryptoPairingSecrets {
  private n = 0;
  override generatePairingCode(): string {
    return `AAAAA${++this.n}`;
  }
}

class RecordingDisplay implements PairingCodeDisplay {
  readonly shown: IssuedPairingCode[] = [];
  readonly locked: number[] = [];
  show(code: IssuedPairingCode): void {
    this.shown.push(code);
  }
  showLocked(until: number): void {
    this.locked.push(until);
  }
  get current(): string {
    return this.shown.at(-1)!.code;
  }
}

let root: string;
let server: BridgeServer | undefined;
let display: RecordingDisplay;
let journal: string[];
const sockets: WebSocket[] = [];

beforeEach(async () => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-pair-")));
  display = new RecordingDisplay();
  journal = [];
  server = await createTestBridgeServer(
    { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root },
    {
      pairingSecrets: new SequenceSecrets(),
      pairingDisplay: display,
      log: (line) => journal.push(line),
    },
  );
});

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
  rmSync(root, { recursive: true, force: true });
});

function connect(origin = ORIGIN) {
  const ws = new WebSocket(`ws://127.0.0.1:${server!.port}`, { origin });
  sockets.push(ws);
  const messages: BridgeEvent[] = [];
  const waiting: Array<() => void> = [];
  ws.on("message", (data) => {
    messages.push(JSON.parse(data.toString()) as BridgeEvent);
    waiting.shift()?.();
  });
  const opened = new Promise<void>((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  const closed = new Promise<number>((resolve) => ws.once("close", (code) => resolve(code)));
  const next = async (): Promise<BridgeEvent> => {
    while (messages.length === 0) await new Promise<void>((r) => waiting.push(r));
    return messages.shift()!;
  };
  return { ws, opened, closed, next, messages };
}

const pairMessage = (code: string, protocolVersion = PROTOCOL_VERSION) =>
  JSON.stringify({ type: "app.pair", protocolVersion, code });

/** Tente un appairage ; renvoie le premier message et le code de fermeture éventuel. */
async function tryPair(code: string) {
  const c = connect();
  await c.opened;
  c.ws.send(pairMessage(code));
  return c;
}

describe("app.pair (intégration WebSocket)", () => {
  it("un code affiché au démarrage : bridge.hello, bridge.paired (token), bridge.snapshot", async () => {
    expect(display.shown).toHaveLength(1);
    const c = await tryPair(display.current);
    expect(await c.next()).toMatchObject({
      type: "bridge.hello",
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(await c.next()).toEqual({ type: "bridge.paired", token: TOKEN });
    expect(await c.next()).toMatchObject({ type: "bridge.snapshot", running: [] });
  });

  it("le token obtenu permet de se reconnecter par app.hello", async () => {
    const first = await tryPair(display.current);
    await first.next();
    const paired = (await first.next()) as { token: string };
    const second = connect();
    await second.opened;
    second.ws.send(
      JSON.stringify({ type: "app.hello", protocolVersion: PROTOCOL_VERSION, token: paired.token }),
    );
    expect((await second.next()).type).toBe("bridge.hello");
  });

  it("le code est à usage unique et un nouveau code est affiché après le succès", async () => {
    const used = display.current;
    const c = await tryPair(used);
    await c.next();
    expect(display.shown).toHaveLength(2);
    expect(display.current).not.toBe(used);

    const again = await tryPair(used);
    expect(await again.next()).toMatchObject({ type: "bridge.rejected", reason: "invalid_code" });
  });

  it("le token n'est envoyé qu'à la connexion appairée, jamais diffusé", async () => {
    const other = connect();
    await other.opened;
    other.ws.send(
      JSON.stringify({ type: "app.hello", protocolVersion: PROTOCOL_VERSION, token: TOKEN }),
    );
    await other.next();
    await other.next(); // snapshot
    await other.next(); // claude.usage
    const c = await tryPair(display.current);
    await c.next();
    await c.next();
    await c.next();
    await new Promise((r) => setTimeout(r, 50));
    expect(other.messages).toEqual([]);
  });

  it("mauvais code : bridge.rejected invalid_code puis fermeture 4005", async () => {
    const c = await tryPair("ZZZZZZ");
    expect(await c.next()).toEqual({
      type: "bridge.rejected",
      reason: "invalid_code",
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(await c.closed).toBe(4005);
    expect(BRIDGE_CLOSE_CODES.invalid_code).toBe(4005);
  });

  it("forme de code invalide : invalid_message (4004), sans compter comme essai", async () => {
    for (let i = 0; i < 8; i++) {
      const c = await tryPair("k7m-4qx");
      expect(await c.next()).toMatchObject({ reason: "invalid_message" });
      expect(await c.closed).toBe(4004);
    }
    const ok = await tryPair(display.current);
    expect((await ok.next()).type).toBe("bridge.hello");
  });

  it("autre version du protocole : protocol_mismatch (4002), sans compter comme essai", async () => {
    for (let i = 0; i < 6; i++) {
      const c = connect();
      await c.opened;
      c.ws.send(pairMessage(display.current, PROTOCOL_VERSION + 1));
      expect(await c.next()).toMatchObject({ reason: "protocol_mismatch" });
      expect(await c.closed).toBe(4002);
    }
    const ok = await tryPair(display.current);
    expect((await ok.next()).type).toBe("bridge.hello");
  });

  it("5 échecs brûlent le code : le 6e essai, même avec le bon code, reçoit too_many_attempts (4006)", async () => {
    const good = display.current;
    for (let i = 0; i < 5; i++) {
      const c = await tryPair("ZZZZZZ");
      expect(await c.next()).toMatchObject({ reason: "invalid_code" });
      await c.closed;
    }
    const sixth = await tryPair(good);
    expect(await sixth.next()).toEqual({
      type: "bridge.rejected",
      reason: "too_many_attempts",
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(await sixth.closed).toBe(4006);
    // Le verrouillage est annoncé dans le terminal, une seule fois, sans nouveau code.
    expect(display.locked).toHaveLength(1);
    expect(display.shown).toHaveLength(1);
  });

  it("Origin interdite : 403 à l'upgrade, avant tout message", async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${server!.port}`, { origin: "https://evil.example" });
    sockets.push(ws);
    const status = await new Promise<number>((resolve, reject) => {
      ws.once("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0));
      ws.once("open", () => reject(new Error("connexion ouverte à tort")));
      ws.once("error", () => undefined);
    });
    expect(status).toBe(403);
    // L'essai n'a pas été compté : le code reste valable.
    const ok = await tryPair(display.current);
    expect((await ok.next()).type).toBe("bridge.hello");
  });

  it("app.pair après authentification : error « déjà authentifié », la connexion reste ouverte", async () => {
    const c = connect();
    await c.opened;
    c.ws.send(
      JSON.stringify({ type: "app.hello", protocolVersion: PROTOCOL_VERSION, token: TOKEN }),
    );
    await c.next();
    await c.next();
    await c.next();
    c.ws.send(pairMessage(display.current));
    expect(await c.next()).toEqual({ type: "error", message: "déjà authentifié" });
    expect(c.ws.readyState).toBe(WebSocket.OPEN);
  });

  it("ni le code ni le token (bridge.paired) n'apparaissent dans le journal des événements", async () => {
    const code = display.current;
    const c = await tryPair(code);
    await c.next();
    await c.next();
    await c.next();
    await c.next();
    await new Promise((r) => setTimeout(r, 50));
    const text = journal.join("\n");
    expect(text).not.toContain(code);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain("bridge.paired");
  });

  it("un message app.pair de plus de 4 Ko avant appairage : fermeture 1009", async () => {
    const c = connect();
    await c.opened;
    c.ws.send(
      JSON.stringify({
        type: "app.pair",
        protocolVersion: PROTOCOL_VERSION,
        code: "A".repeat(5000),
      }),
    );
    expect(await c.closed).toBe(1009);
  });
});
