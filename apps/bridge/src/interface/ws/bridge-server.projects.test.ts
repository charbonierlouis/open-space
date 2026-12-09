import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PROTOCOL_VERSION, type BridgeEvent } from "@open-space/shared/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { loadConfig } from "../../infrastructure/config/load-config";
import type { BridgeServer } from "./bridge-server";
import { createTestBridgeServer } from "./testing/test-bridge-server";

const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token";

let base: string;
let root: string;
let server: BridgeServer | undefined;
const sockets: WebSocket[] = [];

beforeEach(() => {
  base = realpathSync(mkdtempSync(path.join(tmpdir(), "os-proj-")));
  root = path.join(base, "espaces");
  mkdirSync(path.join(root, "beta"), { recursive: true });
  mkdirSync(path.join(root, "alpha"));
  mkdirSync(path.join(root, ".cache"));
  writeFileSync(path.join(root, "notes.txt"), "x");
  mkdirSync(path.join(base, "secret"));
  symlinkSync(path.join(base, "secret"), path.join(root, "externe"));
});

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
  rmSync(base, { recursive: true, force: true });
});

async function authenticated(workspaceRoot = root) {
  server = await createTestBridgeServer(
    { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot },
    { log: () => undefined, logger: { info: () => undefined, error: () => undefined } },
  );
  const ws = new WebSocket(`ws://127.0.0.1:${server.port}`, { origin: ORIGIN });
  sockets.push(ws);
  const messages: BridgeEvent[] = [];
  const waiting: Array<() => void> = [];
  ws.on("message", (data) => {
    messages.push(JSON.parse(data.toString()) as BridgeEvent);
    waiting.shift()?.();
  });
  await new Promise<void>((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  const next = async (): Promise<BridgeEvent> => {
    while (messages.length === 0) await new Promise<void>((r) => waiting.push(r));
    return messages.shift()!;
  };
  ws.send(JSON.stringify({ type: "app.hello", protocolVersion: PROTOCOL_VERSION, token: TOKEN }));
  await next();
  await next();
  await next();
  return { ws, next, messages };
}

describe("projects.list (intégration WebSocket)", () => {
  it("répond projects.listed : noms seulement, triés, sans fichier, dossier caché ni lien externe", async () => {
    const c = await authenticated();
    c.ws.send(JSON.stringify({ type: "projects.list" }));
    expect(await c.next()).toEqual({
      type: "projects.listed",
      projects: [{ name: "alpha" }, { name: "beta" }],
      truncated: false,
    });
  });

  it("racine absente : liste vide, rien n'est créé", async () => {
    const absent = path.join(base, "absente");
    const c = await authenticated(absent);
    c.ws.send(JSON.stringify({ type: "projects.list" }));
    expect(await c.next()).toEqual({ type: "projects.listed", projects: [], truncated: false });
  });

  it("répond à l'émetteur seul", async () => {
    const asker = await authenticated();
    const other = new WebSocket(`ws://127.0.0.1:${server!.port}`, { origin: ORIGIN });
    sockets.push(other);
    const received: BridgeEvent[] = [];
    other.on("message", (data) => received.push(JSON.parse(data.toString()) as BridgeEvent));
    await new Promise<void>((resolve) => other.once("open", () => resolve()));
    other.send(
      JSON.stringify({ type: "app.hello", protocolVersion: PROTOCOL_VERSION, token: TOKEN }),
    );
    await new Promise((r) => setTimeout(r, 100));
    received.length = 0;
    asker.ws.send(JSON.stringify({ type: "projects.list" }));
    await asker.next();
    await new Promise((r) => setTimeout(r, 50));
    expect(received).toEqual([]);
  });

  it("avant authentification : refusé comme toute commande (4004)", async () => {
    server = await createTestBridgeServer(
      { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root },
      { log: () => undefined, logger: { info: () => undefined, error: () => undefined } },
    );
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}`, { origin: ORIGIN });
    sockets.push(ws);
    const closed = new Promise<number>((resolve) => ws.once("close", (code) => resolve(code)));
    await new Promise<void>((resolve) => ws.once("open", () => resolve()));
    ws.send(JSON.stringify({ type: "projects.list" }));
    expect(await closed).toBe(4004);
  });
});
