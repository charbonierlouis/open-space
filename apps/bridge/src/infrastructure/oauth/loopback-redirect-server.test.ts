import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { createConnection } from "node:net";
import type * as Http from "node:http";
import type { Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LoopbackRedirect } from "../../application/ports/loopback-redirect-receiver";
import {
  PREREGISTERED_REDIRECT_PATH,
  PREREGISTERED_REDIRECT_PORT,
  PREREGISTERED_REDIRECT_URI,
} from "../../domain/tools/oauth/preregistered-client";
import { NodeLoopbackRedirectReceiver } from "./loopback-redirect-server";

/** Serveurs créés par l'adapter : permet d'y provoquer une erreur après `listen`. */
const created = vi.hoisted(() => [] as Server[]);
vi.mock("node:http", async (importOriginal) => {
  const actual = await importOriginal<typeof Http>();
  return {
    ...actual,
    createServer: (...args: Parameters<typeof actual.createServer>) => {
      const server = actual.createServer(...args);
      created.push(server);
      return server;
    },
  };
});

const opened: LoopbackRedirect[] = [];
afterEach(async () => {
  await Promise.all(opened.splice(0).map((redirect) => redirect.close()));
});

async function open(): Promise<LoopbackRedirect> {
  const redirect = await new NodeLoopbackRedirectReceiver().open();
  opened.push(redirect);
  return redirect;
}

interface Reply {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
}

/** Requête brute : permet de forcer l'en-tête Host. */
function get(url: string, headers: Record<string, string> = {}, method = "GET"): Promise<Reply> {
  const target = new URL(url);
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port: target.port,
        path: target.pathname + target.search,
        method,
        headers,
      },
      (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

const refused = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    socket.once("connect", () => {
      socket.destroy();
      resolve(false);
    });
    socket.once("error", () => resolve(true));
  });

describe("NodeLoopbackRedirectReceiver", () => {
  it("écoute sur 127.0.0.1, port éphémère, chemin aléatoire propre à chaque ouverture", async () => {
    const a = await open();
    const b = await open();
    const urlA = new URL(a.redirectUri);
    expect(urlA.protocol).toBe("http:");
    expect(urlA.hostname).toBe("127.0.0.1");
    expect(Number(urlA.port)).toBeGreaterThan(0);
    expect(urlA.pathname.length).toBeGreaterThan(30);
    expect(urlA.pathname).not.toBe(new URL(b.redirectUri).pathname);
  });

  it("retour valide : livre code, state ; page « vous pouvez fermer cette fenêtre » ; port fermé après usage", async () => {
    const redirect = await open();
    const waiting = redirect.wait(new AbortController().signal);
    const reply = await get(`${redirect.redirectUri}?code=CODE-1&state=ST-1`);
    expect(reply.status).toBe(200);
    expect(reply.body).toMatch(/fermer cette fenêtre/);
    expect(reply.body).not.toContain("CODE-1");
    expect(reply.headers["cache-control"]).toBe("no-store");
    expect(reply.headers["referrer-policy"]).toBe("no-referrer");
    expect(await waiting).toEqual({ kind: "callback", code: "CODE-1", state: "ST-1" });
    await redirect.close();
    expect(await refused(Number(new URL(redirect.redirectUri).port))).toBe(true);
  });

  it("retour avec error : livré, la page ne reprend pas la valeur reçue", async () => {
    const redirect = await open();
    const waiting = redirect.wait(new AbortController().signal);
    const reply = await get(`${redirect.redirectUri}?error=access_denied%3Cscript%3E&state=ST-1`);
    expect(reply.body).not.toContain("access_denied");
    expect(await waiting).toEqual({
      kind: "callback",
      error: "access_denied<script>",
      state: "ST-1",
    });
  });

  it("usage unique : une fois le retour reçu, le port est fermé", async () => {
    const redirect = await open();
    void redirect.wait(new AbortController().signal);
    await get(`${redirect.redirectUri}?code=A&state=S`);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await refused(Number(new URL(redirect.redirectUri).port))).toBe(true);
  });

  it("un autre chemin : 404, sans consommer l'usage unique", async () => {
    const redirect = await open();
    const waiting = redirect.wait(new AbortController().signal);
    const origin = new URL(redirect.redirectUri).origin;
    expect((await get(`${origin}/favicon.ico`)).status).toBe(404);
    expect((await get(`${origin}/callback/devine?code=X&state=Y`)).status).toBe(404);
    await get(`${redirect.redirectUri}?code=A&state=S`);
    expect(await waiting).toMatchObject({ kind: "callback", code: "A" });
  });

  it("un en-tête Host qui n'est pas 127.0.0.1:<port> est refusé (liaison DNS)", async () => {
    const redirect = await open();
    const waiting = redirect.wait(new AbortController().signal);
    const reply = await get(`${redirect.redirectUri}?code=A&state=S`, { Host: "evil.example" });
    expect(reply.status).toBe(400);
    await get(`${redirect.redirectUri}?code=B&state=S`);
    expect(await waiting).toMatchObject({ code: "B" });
  });

  it("seule la méthode GET est acceptée", async () => {
    const redirect = await open();
    const waiting = redirect.wait(new AbortController().signal);
    expect((await get(`${redirect.redirectUri}?code=A&state=S`, {}, "POST")).status).toBe(405);
    await get(`${redirect.redirectUri}?code=B&state=S`);
    expect(await waiting).toMatchObject({ code: "B" });
  });

  it("signal d'arrêt : aborted, serveur fermé", async () => {
    const redirect = await open();
    const controller = new AbortController();
    const waiting = redirect.wait(controller.signal);
    controller.abort();
    expect(await waiting).toEqual({ kind: "aborted" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await refused(Number(new URL(redirect.redirectUri).port))).toBe(true);
  });

  it("signal déjà interrompu : aborted tout de suite", async () => {
    const redirect = await open();
    const controller = new AbortController();
    controller.abort();
    expect(await redirect.wait(controller.signal)).toEqual({ kind: "aborted" });
  });

  it("close est idempotent", async () => {
    const redirect = await open();
    await redirect.close();
    await redirect.close();
  });

  it("paramètres démesurés : ignorés", async () => {
    const redirect = await open();
    const waiting = redirect.wait(new AbortController().signal);
    await get(`${redirect.redirectUri}?code=${"a".repeat(9_000)}&state=S`);
    expect(await waiting).toEqual({ kind: "callback", state: "S" });
  });

  it("une erreur du serveur après listen n'est pas fatale : l'attente s'achève en aborted", async () => {
    created.length = 0;
    const redirect = await open();
    const waiting = redirect.wait(new AbortController().signal);
    expect(() => created[0]!.emit("error", new Error("EMFILE"))).not.toThrow();
    expect(await waiting).toEqual({ kind: "aborted" });
  });
});

describe("NodeLoopbackRedirectReceiver : adresse fixe d'un client préenregistré (#286)", () => {
  async function openFixed(): Promise<LoopbackRedirect> {
    const opening = await new NodeLoopbackRedirectReceiver().openFixed();
    if (!opening.ok) throw new Error("port fixe indisponible");
    opened.push(opening.redirect);
    return opening.redirect;
  }

  it("écoute sur 127.0.0.1, port constant et chemin fixe", async () => {
    const redirect = await openFixed();
    expect(redirect.redirectUri).toBe(PREREGISTERED_REDIRECT_URI);
    expect(redirect.redirectUri).toBe(
      `http://127.0.0.1:${PREREGISTERED_REDIRECT_PORT}${PREREGISTERED_REDIRECT_PATH}`,
    );
  });

  it("entend le retour sur l'adresse fixe, une seule fois, puis ferme le port", async () => {
    const redirect = await openFixed();
    const waiting = redirect.wait(new AbortController().signal);
    const reply = await get(`${redirect.redirectUri}?code=C&state=S`);
    expect(reply.status).toBe(200);
    expect(await waiting).toEqual({ kind: "callback", code: "C", state: "S" });
    await vi.waitFor(async () => expect(await refused(PREREGISTERED_REDIRECT_PORT)).toBe(true));
  });

  it("refuse un autre chemin, une autre méthode et un Host étranger", async () => {
    const redirect = await openFixed();
    const base = `http://127.0.0.1:${PREREGISTERED_REDIRECT_PORT}`;
    expect((await get(`${base}/autre`)).status).toBe(404);
    expect((await get(redirect.redirectUri, {}, "POST")).status).toBe(405);
    expect((await get(redirect.redirectUri, { Host: "evil.example" })).status).toBe(400);
  });

  it("port déjà pris : réponse dédiée port_busy, sans lever", async () => {
    const first = await openFixed();
    const second = await new NodeLoopbackRedirectReceiver().openFixed();
    expect(second).toEqual({ ok: false, reason: "port_busy" });
    await first.close();
  });

  it("le port fixe est de nouveau libre après fermeture", async () => {
    const first = await openFixed();
    await first.close();
    const again = await new NodeLoopbackRedirectReceiver().openFixed();
    expect(again.ok).toBe(true);
    if (again.ok) await again.redirect.close();
  });

  it("l'ouverture éphémère garde un port variable et un chemin aléatoire", async () => {
    const a = await open();
    const b = await open();
    expect(a.redirectUri).not.toBe(PREREGISTERED_REDIRECT_URI);
    expect(new URL(a.redirectUri).pathname).not.toBe(PREREGISTERED_REDIRECT_PATH);
    expect(new URL(a.redirectUri).pathname).not.toBe(new URL(b.redirectUri).pathname);
  });
});
