// Compatibilité site ↔ bridge (#155) : plage négociée, refus enrichi, session de maintenance,
// mode de lancement et mise à jour, avec la vraie racine de composition.
import {
  BRIDGE_CLOSE_CODES,
  MAINTENANCE_SESSION_TIMEOUT_MS,
  PROTOCOL_VERSION,
  type BridgeEvent,
} from "@open-space/shared/contracts";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import type { BridgeUpdater, UpdatePreparation } from "../../application/ports/bridge-updater";
import type { Scheduler } from "../../application/ports/scheduler";
import { loadConfig } from "../../infrastructure/config/load-config";
import { FakeLogger } from "../../testing/fake-logger";
import type { ComposeBridgeOptions } from "../../composition";
import { createTestBridgeServer } from "./testing/test-bridge-server";
import type { BridgeServer } from "./bridge-server";

/** Version qu'aucun bridge de ce build ne parle encore : une app qui l'exige le trouve trop ancien. */
const TOO_NEW = PROTOCOL_VERSION + 1;

const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token";

class FakeScheduler implements Scheduler {
  recording = false;
  readonly tasks: { delayMs: number; task: () => void; cancelled: boolean }[] = [];
  schedule(delayMs: number, task: () => void): () => void {
    // Le renouvellement du code d'appairage (même durée) est armé au démarrage : on ne l'enregistre pas.
    if (!this.recording) return () => undefined;
    const entry = { delayMs, task, cancelled: false };
    this.tasks.push(entry);
    return () => {
      entry.cancelled = true;
    };
  }
  run(delayMs: number): void {
    for (const t of this.tasks) if (t.delayMs === delayMs && !t.cancelled) t.task();
  }
}

let server: BridgeServer | undefined;
const sockets: WebSocket[] = [];

async function start(options: ComposeBridgeOptions = {}, env: NodeJS.ProcessEnv = {}) {
  server = await createTestBridgeServer(
    { ...loadConfig(env), port: 0, token: TOKEN },
    { logger: new FakeLogger(), ...options },
  );
  return server;
}

function connect(port: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin: ORIGIN });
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

const hello = (protocolVersion: number, maxProtocolVersion?: number, token = TOKEN) =>
  JSON.stringify({
    type: "app.hello",
    protocolVersion,
    ...(maxProtocolVersion === undefined ? {} : { maxProtocolVersion }),
    token,
  });

async function open(port: number, firstMessage: string) {
  const c = connect(port);
  await c.opened;
  c.ws.send(firstMessage);
  return c;
}

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
});

describe("écoute", () => {
  it("n'écoute que sur 127.0.0.1, même si l'environnement demande autre chose", async () => {
    const s = await start({}, { OPEN_SPACE_BRIDGE_HOST: "0.0.0.0", HOST: "0.0.0.0" });
    expect(s.host).toBe("127.0.0.1");
  });
});

describe("poignée de main : plage négociée", () => {
  it("site v13 [12,13] : bridge.hello porte la version négociée, la version du bridge et le mode", async () => {
    const s = await start();
    const c = await open(s.port, hello(12, 13));
    expect(await c.nextMessage()).toEqual({
      type: "bridge.hello",
      protocolVersion: 13,
      bridgeVersion: expect.stringMatching(/^\d+\.\d+\.\d+$/),
      launchMode: "cli",
    });
  });

  it("site v12 (sans max) face à ce bridge v13 : négocie 12, connexion conservée", async () => {
    const s = await start();
    const c = await open(s.port, hello(12));
    expect(await c.nextMessage()).toMatchObject({ type: "bridge.hello", protocolVersion: 12 });
    expect(await c.nextMessage()).toMatchObject({ type: "bridge.snapshot" });
    expect(c.ws.readyState).toBe(WebSocket.OPEN);
  });

  it("site plus récent que le bridge mais avec le minimum commun : négocie la version du bridge", async () => {
    const s = await start();
    const c = await open(s.port, hello(12, 99));
    expect(await c.nextMessage()).toMatchObject({
      type: "bridge.hello",
      protocolVersion: PROTOCOL_VERSION,
    });
  });

  it("annonce le mode de lancement fourni à la composition", async () => {
    const s = await start({ launchMode: "desktop" });
    const c = await open(s.port, hello(12, 13));
    expect(await c.nextMessage()).toMatchObject({ type: "bridge.hello", launchMode: "desktop" });
  });

  it("une plage illisible (min > max) : invalid_message (4004)", async () => {
    const s = await start();
    const c = await open(s.port, hello(13, 12));
    expect(await c.nextMessage()).toMatchObject({
      type: "bridge.rejected",
      reason: "invalid_message",
    });
    expect(await c.closed).toBe(BRIDGE_CLOSE_CODES.invalid_message);
  });
});

describe("refus protocol_mismatch enrichi", () => {
  it("app trop ancienne : outdated app, plage et mode du bridge, fermeture 4002 (sans max, sans token vérifié)", async () => {
    const s = await start();
    const c = await open(s.port, hello(3, 11, "faux"));
    expect(await c.nextMessage()).toEqual({
      type: "bridge.rejected",
      reason: "protocol_mismatch",
      protocolVersion: PROTOCOL_VERSION,
      minProtocolVersion: 12,
      outdated: "app",
      launchMode: "cli",
    });
    expect(await c.closed).toBe(4002);
  });

  it("site sans max trop récent : outdated bridge, fermeture immédiate, jamais de maintenance", async () => {
    const s = await start();
    const c = await open(s.port, hello(PROTOCOL_VERSION + 1));
    const rejected = await c.nextMessage();
    expect(rejected).toMatchObject({ reason: "protocol_mismatch", outdated: "bridge" });
    expect(rejected).not.toHaveProperty("maintenance");
    expect(await c.closed).toBe(4002);
  });

  it("app.pair avec une plage disjointe : refus ordinaire, le code n'est pas consommé", async () => {
    const s = await start();
    const c = connect(s.port);
    await c.opened;
    c.ws.send(
      JSON.stringify({
        type: "app.pair",
        protocolVersion: TOO_NEW,
        maxProtocolVersion: TOO_NEW + 1,
        code: "ABCDEF",
      }),
    );
    const rejected = await c.nextMessage();
    expect(rejected).toMatchObject({ reason: "protocol_mismatch", outdated: "bridge" });
    expect(rejected).not.toHaveProperty("maintenance");
    expect(await c.closed).toBe(4002);
  });

  it("mauvais token avec un bridge trop ancien : refus ordinaire et fermeture, sans maintenance", async () => {
    const s = await start();
    const c = await open(s.port, hello(TOO_NEW, TOO_NEW + 1, "faux"));
    const rejected = await c.nextMessage();
    expect(rejected).toMatchObject({ reason: "protocol_mismatch", outdated: "bridge" });
    expect(rejected).not.toHaveProperty("maintenance");
    expect(await c.closed).toBe(4002);
  });
});

describe("session de maintenance", () => {
  const maintenanceHello = () => hello(TOO_NEW, TOO_NEW + 1);

  it("token valide + bridge trop ancien : refus maintenance, socket gardée, rien d'autre révélé", async () => {
    const s = await start();
    const c = await open(s.port, maintenanceHello());
    expect(await c.nextMessage()).toEqual({
      type: "bridge.rejected",
      reason: "protocol_mismatch",
      protocolVersion: PROTOCOL_VERSION,
      minProtocolVersion: 12,
      outdated: "bridge",
      launchMode: "cli",
      maintenance: true,
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(c.ws.readyState).toBe(WebSocket.OPEN);
    // Ni hello, ni instantané, ni diffusion.
    s.broadcast({ type: "error", message: "diffusion" });
    await new Promise((r) => setTimeout(r, 50));
    expect(c.messages).toEqual([]);
  });

  it("bridge.update est permis : en ligne de commande, unsupported", async () => {
    const s = await start();
    const c = await open(s.port, maintenanceHello());
    await c.nextMessage();
    c.ws.send(JSON.stringify({ type: "bridge.update", requestId: "r1" }));
    expect(await c.nextMessage()).toEqual({
      type: "bridge.update_status",
      requestId: "r1",
      state: "unsupported",
    });
    expect(c.ws.readyState).toBe(WebSocket.OPEN);
  });

  it("toute autre commande ferme la connexion avec 4002", async () => {
    const s = await start();
    const c = await open(s.port, maintenanceHello());
    await c.nextMessage();
    c.ws.send(JSON.stringify({ type: "projects.list" }));
    expect(await c.closed).toBe(4002);
  });

  it("un message illisible ferme aussi la connexion avec 4002", async () => {
    const s = await start();
    const c = await open(s.port, maintenanceHello());
    await c.nextMessage();
    c.ws.send("{cassé");
    expect(await c.closed).toBe(4002);
  });

  it("se ferme après MAINTENANCE_SESSION_TIMEOUT_MS", async () => {
    const scheduler = new FakeScheduler();
    const s = await start({ scheduler });
    scheduler.recording = true;
    const c = await open(s.port, maintenanceHello());
    await c.nextMessage();
    scheduler.run(MAINTENANCE_SESSION_TIMEOUT_MS);
    expect(await c.closed).toBe(4002);
  });

  it("la minuterie est suspendue pendant la mise à jour puis relancée si elle se termine sans installation", async () => {
    const scheduler = new FakeScheduler();
    let release: (result: UpdatePreparation) => void = () => {};
    const updater: BridgeUpdater = {
      prepare: () => new Promise<UpdatePreparation>((resolve) => (release = resolve)),
      install: () => Promise.resolve(),
    };
    const s = await start({ scheduler, launchMode: "desktop", updater });
    scheduler.recording = true;
    const c = await open(s.port, maintenanceHello());
    await c.nextMessage();
    c.ws.send(JSON.stringify({ type: "bridge.update", requestId: "r1" }));
    expect(await c.nextMessage()).toMatchObject({ state: "checking" });
    // Mise à jour en cours : l'échéance ne ferme pas la session.
    scheduler.run(MAINTENANCE_SESSION_TIMEOUT_MS);
    await new Promise((r) => setTimeout(r, 50));
    expect(c.ws.readyState).toBe(WebSocket.OPEN);
    release({ kind: "up_to_date" });
    expect(await c.nextMessage()).toMatchObject({ state: "up_to_date" });
    // Terminée sans installation : la minuterie est relancée.
    scheduler.run(MAINTENANCE_SESSION_TIMEOUT_MS);
    expect(await c.closed).toBe(4002);
  });

  it("mise à jour de l'application de bureau depuis la session de maintenance : jusqu'à installing", async () => {
    const updater = new RecordingUpdater({ kind: "ready", version: "2.0.0" });
    const s = await start({ launchMode: "desktop", updater });
    const c = await open(s.port, maintenanceHello());
    expect(await c.nextMessage()).toMatchObject({ maintenance: true, launchMode: "desktop" });
    c.ws.send(JSON.stringify({ type: "bridge.update", requestId: "r1" }));
    const states: BridgeEvent[] = [];
    for (let i = 0; i < 3; i++) states.push(await c.nextMessage());
    expect(states).toEqual([
      { type: "bridge.update_status", requestId: "r1", state: "checking" },
      { type: "bridge.update_status", requestId: "r1", state: "downloading", percent: 50 },
      { type: "bridge.update_status", requestId: "r1", state: "installing", version: "2.0.0" },
    ]);
    expect(updater.installs).toBe(1);
  });
});

class RecordingUpdater implements BridgeUpdater {
  installs = 0;
  constructor(private readonly outcome: UpdatePreparation) {}
  prepare(onProgress: (percent: number) => void): Promise<UpdatePreparation> {
    onProgress(50);
    return Promise.resolve(this.outcome);
  }
  install(): Promise<void> {
    this.installs++;
    return Promise.resolve();
  }
}

describe("bridge.update en session normale", () => {
  it("bridge en ligne de commande : unsupported, à l'émetteur seul", async () => {
    const s = await start();
    const a = await open(s.port, hello(12, 13));
    const b = await open(s.port, hello(12, 13));
    for (const c of [a, b]) {
      await c.nextMessage();
      await c.nextMessage();
    }
    a.ws.send(JSON.stringify({ type: "bridge.update", requestId: "r1" }));
    expect(await a.nextMessage()).toEqual({
      type: "bridge.update_status",
      requestId: "r1",
      state: "unsupported",
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(b.messages).toEqual([]);
  });

  it("pair négocié en v12 : bridge.update est refusé comme une commande inconnue (error)", async () => {
    const s = await start();
    const c = await open(s.port, hello(12));
    await c.nextMessage();
    await c.nextMessage();
    c.ws.send(JSON.stringify({ type: "bridge.update", requestId: "r1" }));
    expect(await c.nextMessage()).toMatchObject({ type: "error" });
  });

  it("application de bureau : checking, progression, installing", async () => {
    const updater = new RecordingUpdater({ kind: "ready", version: "2.0.0" });
    const s = await start({ launchMode: "desktop", updater });
    const c = await open(s.port, hello(12, 13));
    await c.nextMessage();
    await c.nextMessage();
    c.ws.send(JSON.stringify({ type: "bridge.update", requestId: "r1", force: true }));
    const received: BridgeEvent[] = [];
    for (let i = 0; i < 3; i++) received.push(await c.nextMessage());
    expect(received.map((e) => (e as { state: string }).state)).toEqual([
      "checking",
      "downloading",
      "installing",
    ]);
  });
});

describe("refus : marche à suivre dans la console du bridge en ligne de commande", () => {
  it("bridge trop ancien : git pull && pnpm install, sans jamais journaliser le token", async () => {
    const logger = new FakeLogger();
    const s = await start({ logger });
    const c = await open(s.port, hello(TOO_NEW, TOO_NEW + 1));
    await c.nextMessage();
    expect(logger.infos.join("\n")).toContain(
      "Ce bridge est trop ancien : git pull && pnpm install, puis relancez pnpm dev",
    );
    expect([...logger.infos, ...logger.errors].join("\n")).not.toContain(TOKEN);
  });

  it("app trop ancienne : recharger la page", async () => {
    const logger = new FakeLogger();
    const s = await start({ logger });
    const c = await open(s.port, hello(3, 11));
    await c.nextMessage();
    expect(logger.infos.join("\n")).toContain("Rechargez la page d'Open Space");
  });

  it("application de bureau : pas de commande de terminal dans le journal", async () => {
    const logger = new FakeLogger();
    const s = await start({ logger, launchMode: "desktop" });
    const c = await open(s.port, hello(TOO_NEW, TOO_NEW + 1));
    await c.nextMessage();
    expect(logger.infos.join("\n")).not.toContain("git pull");
  });
});
