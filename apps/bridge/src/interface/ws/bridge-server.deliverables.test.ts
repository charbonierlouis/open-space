import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PROTOCOL_VERSION, type BridgeEvent } from "@open-space/shared/contracts";
import {
  DELIVERABLE_CHUNK_DATA_LENGTH,
  MAX_DELIVERABLE_READ_BYTES,
} from "@open-space/shared/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { loadConfig } from "../../infrastructure/config/load-config";
import { FakeFileRevealer } from "../../testing/fake-deliverable-ports";
import type { BridgeServer } from "./bridge-server";
import { createTestBridgeServer } from "./testing/test-bridge-server";

const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token";
const SECRET_CONTENT = "contenu-ultra-secret-7731";

let base: string;
let root: string;
let project: string;
let server: BridgeServer | undefined;
let logs: string[];
const sockets: WebSocket[] = [];
const revealer = new FakeFileRevealer();

beforeEach(() => {
  logs = [];
  revealer.revealed.length = 0;
  revealer.outcome = "revealed";
  base = realpathSync(mkdtempSync(path.join(tmpdir(), "os-deliv-")));
  root = path.join(base, "espaces");
  project = path.join(root, "projet");
  mkdirSync(path.join(project, "docs"), { recursive: true });
  mkdirSync(path.join(project, ".git"));
  mkdirSync(path.join(root, "autre"));
  writeFileSync(path.join(project, "docs", "plan.md"), "# Plan\n");
  writeFileSync(path.join(project, "vide.txt"), "");
  writeFileSync(path.join(project, ".env"), SECRET_CONTENT);
  writeFileSync(path.join(project, ".env.local"), SECRET_CONTENT);
  writeFileSync(path.join(project, "id_rsa"), SECRET_CONTENT);
  writeFileSync(path.join(project, "x.pem"), SECRET_CONTENT);
  writeFileSync(path.join(project, ".git", "config"), SECRET_CONTENT);
  writeFileSync(path.join(root, "autre", "secret.md"), SECRET_CONTENT);
  writeFileSync(path.join(base, "hors.txt"), SECRET_CONTENT);
  symlinkSync(path.join(root, "autre", "secret.md"), path.join(project, "lien-sortant.md"));
  symlinkSync(path.join(base, "hors.txt"), path.join(project, "lien-hors-racine.txt"));
  symlinkSync(path.join(project, ".env"), path.join(project, "lien-env.txt"));
  symlinkSync(path.join(root, "autre"), path.join(project, "dossier-sortant"));
});

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
  rmSync(base, { recursive: true, force: true });
});

async function connect() {
  const ws = new WebSocket(`ws://127.0.0.1:${server!.port}`, { origin: ORIGIN });
  sockets.push(ws);
  const messages: BridgeEvent[] = [];
  ws.on("message", (data) => messages.push(JSON.parse(data.toString()) as BridgeEvent));
  await new Promise<void>((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  ws.send(JSON.stringify({ type: "app.hello", protocolVersion: PROTOCOL_VERSION, token: TOKEN }));
  await vi.waitFor(() => expect(messages.some((m) => m.type === "bridge.hello")).toBe(true));
  messages.length = 0;
  return {
    ws,
    messages,
    send: (command: object) => ws.send(JSON.stringify(command)),
  };
}

async function start() {
  server = await createTestBridgeServer(
    { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root },
    {
      log: (line) => logs.push(line),
      logger: { info: (line) => logs.push(line), error: (line) => logs.push(line) },
      revealer,
    },
  );
  return connect();
}

const read = (path: string, requestId = "r1", workingDirectory = "projet") => ({
  type: "deliverable.read",
  requestId,
  workingDirectory,
  path,
});

const failure = async (c: Awaited<ReturnType<typeof start>>, requestId = "r1") => {
  await vi.waitFor(() =>
    expect(c.messages.some((m) => m.type === "deliverable.failed")).toBe(true),
  );
  return c.messages.find((m) => m.type === "deliverable.failed" && m.requestId === requestId) as
    Extract<BridgeEvent, { type: "deliverable.failed" }> | undefined;
};
const chunks = (c: Awaited<ReturnType<typeof start>>, requestId = "r1") =>
  c.messages.filter(
    (m): m is Extract<BridgeEvent, { type: "deliverable.chunk" }> =>
      m.type === "deliverable.chunk" && m.requestId === requestId,
  );

describe("deliverable.read (intégration WebSocket)", () => {
  it("renvoie le contenu en un morceau base64", async () => {
    const c = await start();
    c.send(read("docs/plan.md"));
    await vi.waitFor(() => expect(chunks(c)).toHaveLength(1));
    expect(chunks(c)[0]).toEqual({
      type: "deliverable.chunk",
      requestId: "r1",
      seq: 0,
      total: 1,
      bytes: 7,
      data: Buffer.from("# Plan\n").toString("base64"),
    });
  });

  it("fichier vide : un morceau, data vide", async () => {
    const c = await start();
    c.send(read("vide.txt"));
    await vi.waitFor(() => expect(chunks(c)).toHaveLength(1));
    expect(chunks(c)[0]).toMatchObject({ seq: 0, total: 1, bytes: 0, data: "" });
  });

  it("gros fichier : morceaux en ordre, bornés, qui redonnent le fichier", async () => {
    const content = Buffer.from(Array.from({ length: 600_000 }, (_, i) => i % 253));
    writeFileSync(path.join(project, "gros.bin"), content);
    const c = await start();
    c.send(read("gros.bin"));
    await vi.waitFor(() => expect(chunks(c).length).toBeGreaterThanOrEqual(4));
    await vi.waitFor(() => {
      const all = chunks(c);
      expect(all.at(-1)!.seq).toBe(all.at(-1)!.total - 1);
    });
    const all = chunks(c);
    expect(all.map((m) => m.seq)).toEqual(all.map((_, i) => i));
    expect(all.every((m) => m.data.length <= DELIVERABLE_CHUNK_DATA_LENGTH)).toBe(true);
    const joined = Buffer.concat(all.map((m) => Buffer.from(m.data, "base64")));
    expect(joined.equals(content)).toBe(true);
  });

  it("au-delà de 20 Mio : too_large avec la taille, sans morceau", async () => {
    const big = path.join(project, "enorme.bin");
    writeFileSync(big, "");
    truncateSync(big, MAX_DELIVERABLE_READ_BYTES + 1);
    const c = await start();
    c.send(read("enorme.bin"));
    expect(await failure(c)).toEqual({
      type: "deliverable.failed",
      requestId: "r1",
      reason: "too_large",
      bytes: MAX_DELIVERABLE_READ_BYTES + 1,
    });
    expect(chunks(c)).toEqual([]);
  });

  it.each([
    ["remontée", "../autre/secret.md", "invalid_request"],
    ["remontée profonde", "docs/../../autre/secret.md", "invalid_request"],
    ["chemin absolu", "/etc/passwd", "invalid_request"],
    ["absolu vers un fichier réel", path.join("/", "tmp"), "invalid_request"],
    ["antislash", "docs\\plan.md", "invalid_request"],
    ["antislash de remontée", "..\\autre\\secret.md", "invalid_request"],
    ["octet nul", "docs/plan.md\u0000.png", "invalid_request"],
    ["segment vide", "docs//plan.md", "invalid_request"],
    ["encodage %2e%2e (jamais décodé)", "%2e%2e/autre/secret.md", "not_found"],
    ["encodage %2f", "..%2fautre%2fsecret.md", "not_found"],
    ["encodage unicode de point", "․․/autre/secret.md", "not_found"],
  ])("traversée : %s", async (_name, requested, reason) => {
    const c = await start();
    c.send(read(requested));
    expect((await failure(c))?.reason).toBe(reason);
    expect(chunks(c)).toEqual([]);
    expect(JSON.stringify(c.messages)).not.toContain(SECRET_CONTENT);
  });

  it.each([
    ["dossier de travail hors de la racine", "../..", "outside_project"],
    ["dossier de travail absolu", "/etc", "outside_project"],
    ["dossier de travail inexistant", "nope", "not_found"],
  ])("%s", async (_name, workingDirectory, reason) => {
    const c = await start();
    c.send(read("docs/plan.md", "r1", workingDirectory));
    expect((await failure(c))?.reason).toBe(reason);
  });

  it.each([
    ["lien vers un fichier d'un autre projet", "lien-sortant.md"],
    ["lien vers un fichier hors de la racine", "lien-hors-racine.txt"],
    ["lien vers un dossier extérieur", "dossier-sortant/secret.md"],
  ])("lien symbolique sortant : %s", async (_name, requested) => {
    const c = await start();
    c.send(read(requested));
    expect((await failure(c))?.reason).toBe("outside_project");
    expect(JSON.stringify(c.messages)).not.toContain(SECRET_CONTENT);
  });

  it("lien symbolique vers .env : sensitive", async () => {
    const c = await start();
    c.send(read("lien-env.txt"));
    expect((await failure(c))?.reason).toBe("sensitive");
    expect(JSON.stringify(c.messages)).not.toContain(SECRET_CONTENT);
  });

  it.each([".env", ".env.local", "id_rsa", "x.pem", ".git/config"])(
    "fichier sensible %s : sensitive",
    async (requested) => {
      const c = await start();
      c.send(read(requested));
      expect((await failure(c))?.reason).toBe("sensitive");
      expect(JSON.stringify(c.messages)).not.toContain(SECRET_CONTENT);
    },
  );

  it("fichier absent : not_found ; dossier : not_a_file", async () => {
    const c = await start();
    c.send(read("absent.md", "r1"));
    c.send(read("docs", "r2"));
    await vi.waitFor(() => expect(c.messages).toHaveLength(2));
    expect(c.messages).toEqual([
      { type: "deliverable.failed", requestId: "r1", reason: "not_found" },
      { type: "deliverable.failed", requestId: "r2", reason: "not_a_file" },
    ]);
  });

  it("requestId invalide : error, rien n'est lu", async () => {
    const c = await start();
    c.send(read("docs/plan.md", "id avec espace"));
    await vi.waitFor(() => expect(c.messages).toHaveLength(1));
    expect(c.messages[0]).toMatchObject({ type: "error" });
  });

  it("une nouvelle lecture remplace la précédente : superseded", async () => {
    const huge = path.join(project, "huge.bin");
    writeFileSync(huge, Buffer.alloc(MAX_DELIVERABLE_READ_BYTES, 7));
    const c = await start();
    c.send(read("huge.bin", "r1"));
    c.send(read("docs/plan.md", "r2"));
    await vi.waitFor(() => expect(chunks(c, "r2")).toHaveLength(1));
    expect(c.messages.find((m) => m.type === "deliverable.failed" && m.requestId === "r1")).toEqual(
      { type: "deliverable.failed", requestId: "r1", reason: "superseded" },
    );
    // L'ancienne lecture n'a pas terminé son envoi.
    const sent = chunks(c, "r1");
    expect(sent.length).toBeLessThan(sent[0]?.total ?? Infinity);
  });

  it("répond à l'émetteur seul", async () => {
    const asker = await start();
    const other = await connect();
    asker.send(read("docs/plan.md"));
    await vi.waitFor(() => expect(chunks(asker)).toHaveLength(1));
    asker.send(read(".env", "r2"));
    await failure(asker, "r2");
    expect(other.messages).toEqual([]);
  });

  it("une connexion fermée en pleine lecture n'empêche ni le bridge ni les autres connexions", async () => {
    writeFileSync(path.join(project, "huge.bin"), Buffer.alloc(MAX_DELIVERABLE_READ_BYTES, 7));
    const first = await start();
    const second = await connect();
    first.send(read("huge.bin"));
    await vi.waitFor(() => expect(first.messages.length).toBeGreaterThan(0));
    first.ws.terminate();
    second.send(read("docs/plan.md", "r9"));
    await vi.waitFor(() => expect(chunks(second, "r9")).toHaveLength(1));
  });

  it("ne journalise ni contenu, ni chemin, ni dossier", async () => {
    const c = await start();
    c.send(read("docs/plan.md", "r1"));
    c.send(read(".env", "r2"));
    c.send(read("../autre/secret.md", "r3"));
    await vi.waitFor(() => expect(c.messages.length).toBeGreaterThanOrEqual(3));
    const logged = logs.join("\n");
    for (const forbidden of [SECRET_CONTENT, "plan.md", "projet", ".env", "secret.md", "# Plan"]) {
      expect(logged).not.toContain(forbidden);
    }
  });
});

describe("deliverable.reveal (intégration WebSocket)", () => {
  const reveal = (requested: string, requestId = "r1") => ({
    type: "deliverable.reveal",
    requestId,
    workingDirectory: "projet",
    path: requested,
  });

  it("ouvre l'explorateur sur le chemin réel puis répond revealed", async () => {
    const c = await start();
    c.send(reveal("docs/plan.md"));
    await vi.waitFor(() => expect(c.messages).toHaveLength(1));
    expect(c.messages[0]).toEqual({ type: "deliverable.revealed", requestId: "r1" });
    expect(revealer.revealed).toEqual([path.join(project, "docs", "plan.md")]);
  });

  it("mêmes refus que la lecture, sans lancer l'explorateur", async () => {
    const c = await start();
    c.send(reveal(".env", "r1"));
    await vi.waitFor(() => expect(c.messages).toHaveLength(1));
    c.send(reveal("lien-sortant.md", "r2"));
    await vi.waitFor(() => expect(c.messages).toHaveLength(2));
    c.send(reveal("../autre/secret.md", "r3"));
    await vi.waitFor(() => expect(c.messages).toHaveLength(3));
    expect(c.messages).toEqual([
      { type: "deliverable.failed", requestId: "r1", reason: "sensitive" },
      { type: "deliverable.failed", requestId: "r2", reason: "outside_project" },
      { type: "deliverable.failed", requestId: "r3", reason: "invalid_request" },
    ]);
    expect(revealer.revealed).toEqual([]);
  });

  it("explorateur indisponible : reveal_unavailable", async () => {
    revealer.outcome = "unavailable";
    const c = await start();
    c.send(reveal("docs/plan.md"));
    await vi.waitFor(() => expect(c.messages).toHaveLength(1));
    expect(c.messages[0]).toEqual({
      type: "deliverable.failed",
      requestId: "r1",
      reason: "reveal_unavailable",
    });
  });
});

describe("hors authentification", () => {
  it("deliverable.read avant app.hello est refusé comme toute commande", async () => {
    server = await createTestBridgeServer(
      { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root },
      { log: () => undefined, logger: { info: () => undefined, error: () => undefined } },
    );
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}`, { origin: ORIGIN });
    sockets.push(ws);
    const received: BridgeEvent[] = [];
    ws.on("message", (data) => received.push(JSON.parse(data.toString()) as BridgeEvent));
    await new Promise<void>((resolve) => ws.once("open", () => resolve()));
    ws.send(JSON.stringify(read("docs/plan.md")));
    await vi.waitFor(() => expect(received.some((m) => m.type === "bridge.rejected")).toBe(true));
    expect(received.some((m) => m.type === "deliverable.chunk")).toBe(false);
  });
});
