// Intégration : l'hôte du bridge tourne dans un VRAI processus Node (fork avec canal IPC, qui imite
// `parentPort` du processus utilitaire d'Electron), avec la vraie racine de composition du bridge.
import { fork, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createServer, type Server } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PROTOCOL_VERSION } from "@open-space/shared/domain";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import type { BridgeHostMessage } from "../../application/ports/bridge-host-message";

const here = path.dirname(fileURLToPath(import.meta.url));
const hostScript = path.join(here, "bridge-host.ts");
const desktopRoot = path.resolve(here, "../../..");
const ORIGIN = "http://localhost:3000";

let home: string;
const children: ChildProcess[] = [];
/** Fin réelle de chaque processus hôte : le dossier temporaire n'est supprimé qu'après. */
const exits: Array<Promise<unknown>> = [];
const servers: Server[] = [];
const sockets: WebSocket[] = [];

beforeEach(() => {
  home = realpathSync(mkdtempSync(path.join(tmpdir(), "os-host-")));
});
afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.terminate();
  for (const child of children.splice(0)) child.kill("SIGKILL");
  await Promise.all(exits.splice(0));
  for (const server of servers.splice(0)) await new Promise((r) => server.close(r));
  // L'hôte (ou un sous-processus) peut encore écrire dans le dossier : nouvelles tentatives (ENOTEMPTY).
  await rm(home, { recursive: true, force: true, maxRetries: 3 });
});

interface Host {
  child: ChildProcess;
  messages: BridgeHostMessage[];
  waitFor<T extends BridgeHostMessage["type"]>(
    type: T,
  ): Promise<Extract<BridgeHostMessage, { type: T }>>;
  exited: Promise<number | null>;
}

function startHost(env: Record<string, string> = {}): Host {
  const child = fork(hostScript, [], {
    cwd: desktopRoot,
    execArgv: ["--import", "tsx"],
    stdio: ["ignore", "pipe", "pipe", "ipc"],
    env: {
      PATH: process.env.PATH,
      HOME: home,
      USERPROFILE: home,
      OPEN_SPACE_BRIDGE_PORT: "0",
      OPEN_SPACE_WORKSPACE_ROOT: path.join(home, "Espaces"),
      ...env,
    },
  });
  children.push(child);
  child.stdout?.resume();
  child.stderr?.resume();
  const messages: BridgeHostMessage[] = [];
  const waiters: Array<() => void> = [];
  child.on("message", (message) => {
    messages.push(message as BridgeHostMessage);
    for (const waiter of waiters.splice(0)) waiter();
  });
  const exited = new Promise<number | null>((resolve) =>
    child.once("exit", (code) => resolve(code)),
  );
  exits.push(exited);
  return {
    child,
    messages,
    exited,
    async waitFor(type) {
      for (;;) {
        const found = messages.find((m) => m.type === type);
        if (found) return found as never;
        await new Promise<void>((resolve) => waiters.push(resolve));
      }
    },
  };
}

function connect(port: number, host = "127.0.0.1"): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://${host}:${port}`, { origin: ORIGIN });
    sockets.push(ws);
    ws.once("open", () => resolve(ws));
    ws.once("error", reject);
  });
}

describe("hôte du bridge (processus réel)", () => {
  it("démarre le bridge : écoute sur 127.0.0.1 et publie le code d'appairage", async () => {
    const host = startHost();
    const listening = await host.waitFor("listening");
    expect(listening.host).toBe("127.0.0.1");
    expect(listening.port).toBeGreaterThan(0);
    const pairing = await host.waitFor("pairing-code");
    expect(pairing.code).toMatch(/^[A-Z0-9]{6}$/);
    expect(pairing.expiresAt).toBeGreaterThan(Date.now());
  });

  it("n'écoute que sur 127.0.0.1 : toute autre adresse est refusée", async () => {
    const host = startHost();
    const { port } = await host.waitFor("listening");
    await expect(connect(port, "127.0.0.1")).resolves.toBeDefined();
    // Toute la plage 127/8 est la boucle locale sous Linux : seule 127.0.0.1 doit répondre.
    await expect(connect(port, "127.0.0.2")).rejects.toThrow();
    // Et aucune adresse non bouclée de la machine ne doit répondre.
    const external = Object.values(networkInterfaces())
      .flat()
      .filter((a) => a !== undefined && !a.internal && a.family === "IPv4")
      .map((a) => a!.address);
    for (const address of external) await expect(connect(port, address)).rejects.toThrow();
  });

  it("une variable d'environnement ne peut pas ouvrir le bridge au réseau", async () => {
    const host = startHost({ OPEN_SPACE_BRIDGE_HOST: "0.0.0.0", HOST: "0.0.0.0" });
    const listening = await host.waitFor("listening");
    expect(listening.host).toBe("127.0.0.1");
  });

  it("une page web peut s'y relier avec le code d'appairage, ce que la coque apprend", async () => {
    const host = startHost();
    const { port } = await host.waitFor("listening");
    const { code } = await host.waitFor("pairing-code");
    const ws = await connect(port);
    const received: Array<{ type: string }> = [];
    ws.on("message", (data) => received.push(JSON.parse(data.toString())));
    ws.send(JSON.stringify({ type: "app.pair", protocolVersion: PROTOCOL_VERSION, code }));
    await expect.poll(() => received.map((m) => m.type)).toContain("bridge.paired");
    const linked = await host.waitFor("linked-pages");
    expect(linked.count).toBe(1);
  });

  it("un code de lien demandé par la coque relie une page une seule fois, et le code affiché reste valable", async () => {
    const host = startHost();
    const { port } = await host.waitFor("listening");
    const { code: displayed } = await host.waitFor("pairing-code");
    host.child.send({ type: "issue-link-code", requestId: 1 });
    const issued = await host.waitFor("link-code");
    expect(issued.requestId).toBe(1);
    expect(issued.code).toMatch(/^[A-Z0-9]{6}$/);
    expect(issued.code).not.toBe(displayed);

    const pair = async (code: string) => {
      const ws = await connect(port);
      const received: Array<{ type: string; reason?: string }> = [];
      ws.on("message", (data) => received.push(JSON.parse(data.toString())));
      ws.send(JSON.stringify({ type: "app.pair", protocolVersion: PROTOCOL_VERSION, code }));
      await expect
        .poll(() => received.map((m) => m.type).some((t) => /paired|rejected/.test(t)))
        .toBe(true);
      return received;
    };
    expect((await pair(issued.code)).map((m) => m.type)).toContain("bridge.paired");
    // Usage unique : la réutilisation est refusée.
    expect(await pair(issued.code)).toContainEqual(
      expect.objectContaining({ type: "bridge.rejected", reason: "invalid_code" }),
    );
    // Le code affiché n'a pas tourné : il relie encore.
    expect((await pair(displayed)).map((m) => m.type)).toContain("bridge.paired");
  });

  it("refuse une page d'une origine non autorisée", async () => {
    const host = startHost();
    const { port } = await host.waitFor("listening");
    const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin: "https://evil.example" });
    sockets.push(ws);
    const outcome = await new Promise<string>((resolve) => {
      ws.once("open", () => resolve("open"));
      ws.once("error", () => resolve("error"));
      ws.once("close", () => resolve("close"));
    });
    expect(["error", "close"]).toContain(outcome);
  });

  it("l'origine de l'app web transmise par la coque est autorisée", async () => {
    const host = startHost({ OPEN_SPACE_ALLOWED_ORIGINS: "https://app.example.com" });
    const { port } = await host.waitFor("listening");
    const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin: "https://app.example.com" });
    sockets.push(ws);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });
  });

  it("s'arrête proprement sur demande : « stopped » puis sortie avec le code 0", async () => {
    const host = startHost();
    await host.waitFor("listening");
    host.child.send({ type: "stop" });
    await host.waitFor("stopped");
    expect(await host.exited).toBe(0);
  });

  it("ignore un message invalide puis s'arrête quand même sur une vraie demande", async () => {
    const host = startHost();
    await host.waitFor("listening");
    host.child.send({ type: "format-disk" });
    host.child.send({ type: "stop" });
    expect(await host.exited).toBe(0);
  });

  it("signale l'erreur quand le port est déjà occupé, puis quitte en erreur", async () => {
    const blocker = createServer();
    servers.push(blocker);
    await new Promise<void>((resolve) => blocker.listen(0, "127.0.0.1", resolve));
    const busy = (blocker.address() as { port: number }).port;
    const host = startHost({ OPEN_SPACE_BRIDGE_PORT: String(busy) });
    const failed = await host.waitFor("failed");
    expect(failed.message).toMatch(/EADDRINUSE|address already in use/i);
    expect(await host.exited).toBe(1);
  });

  it("signale une configuration invalide (racine relative) sans écouter", async () => {
    const host = startHost({ OPEN_SPACE_WORKSPACE_ROOT: "relatif" });
    const failed = await host.waitFor("failed");
    expect(failed.message.length).toBeGreaterThan(0);
    expect(await host.exited).toBe(1);
    expect(host.messages.some((m) => m.type === "listening")).toBe(false);
  });

  describe("accord local (#156)", () => {
    const SECRET = "SUPER-SECRET-VALUE-123";
    // Liaison d'un plugin (#290 : les connecteurs viennent de Claude Code) : dossier des plugins par défaut.
    const SLACK = { kind: "plugin", id: "acme", name: "Acme", path: "acme" };
    beforeEach(() => {
      mkdirSync(path.join(home, ".open-space", "plugins", "acme"), { recursive: true });
    });

    /** Page reliée (code d'appairage) qui demande la liaison de l'outil et note les `tool.status`. */
    async function pairedPage(host: Host) {
      const { port } = await host.waitFor("listening");
      const { code } = await host.waitFor("pairing-code");
      const ws = await connect(port);
      const events: Array<{ type: string; status?: string; message?: string }> = [];
      ws.on("message", (data) => events.push(JSON.parse(data.toString())));
      ws.send(JSON.stringify({ type: "app.pair", protocolVersion: PROTOCOL_VERSION, code }));
      await expect.poll(() => events.map((e) => e.type)).toContain("bridge.paired");
      const statuses = () => events.filter((e) => e.type === "tool.status").map((e) => e.status);
      return { ws, events, statuses };
    }

    it("accord : la coque reçoit la demande, répond avec la clé, le plugin est relié", async () => {
      const host = startHost();
      const page = await pairedPage(host);
      page.ws.send(JSON.stringify({ type: "tool.link", tool: SLACK }));
      const request = await host.waitFor("consent-request");
      expect(request.prompt.collects).toBe("none");
      expect(request.prompt.lines.join("\n")).toContain(ORIGIN);
      await expect.poll(page.statuses).toContain("awaiting_local_approval");
      host.child.send({
        type: "consent-response",
        requestId: request.requestId,
        decision: { approved: true },
      });
      await expect.poll(page.statuses).toContain("linked");
      expect(JSON.stringify([host.messages, page.events])).not.toContain(SECRET);
    });

    it("refus : l'outil reste non relié", async () => {
      const host = startHost();
      const page = await pairedPage(host);
      page.ws.send(JSON.stringify({ type: "tool.link", tool: SLACK }));
      const request = await host.waitFor("consent-request");
      host.child.send({
        type: "consent-response",
        requestId: request.requestId,
        decision: { approved: false },
      });
      await expect.poll(page.statuses).toContain("unlinked");
      expect(page.statuses()).not.toContain("linked");
    });

    it("sans réponse : la demande expire, la coque reçoit l'annulation et l'outil reste non relié", async () => {
      const host = startHost({ OPEN_SPACE_CONSENT_TIMEOUT_MS: "300" });
      const page = await pairedPage(host);
      page.ws.send(JSON.stringify({ type: "tool.link", tool: SLACK }));
      const request = await host.waitFor("consent-request");
      const cancel = await host.waitFor("consent-cancel");
      expect(cancel.requestId).toBe(request.requestId);
      await expect.poll(page.statuses).toContain("unlinked");
      expect(page.statuses()).not.toContain("linked");
    });

    it("une réponse mal formée (clé invalide) est ignorée : la demande reste ouverte", async () => {
      const host = startHost({ OPEN_SPACE_CONSENT_TIMEOUT_MS: "1500" });
      const page = await pairedPage(host);
      page.ws.send(JSON.stringify({ type: "tool.link", tool: SLACK }));
      const request = await host.waitFor("consent-request");
      host.child.send({
        type: "consent-response",
        requestId: request.requestId,
        decision: { approved: true, credential: { kind: "headers", headers: { "X Bad": SECRET } } },
      });
      await host.waitFor("consent-cancel");
      expect(page.statuses()).not.toContain("linked");
      expect(JSON.stringify(host.messages)).not.toContain(SECRET);
    });
  });
});
