import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { createConnection, createServer as createNetServer } from "node:net";
import type * as Http from "node:http";
import type { Server } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoopbackRedirect } from "../../application/ports/loopback-redirect-receiver";
import {
  PREREGISTERED_REDIRECT_PATH,
  PREREGISTERED_REDIRECT_PORT,
  PREREGISTERED_REDIRECT_URI,
} from "../../domain/tools/oauth/preregistered-client";
import { NodeLoopbackRedirectReceiver } from "./loopback-redirect-server";

/** Serveurs créés par l'adapter : permet d'y provoquer une erreur après `listen`. */
const created = vi.hoisted(() => [] as Server[]);
/** Si défini, `listen` échoue avec ce code (EACCES : plage réservée par Windows). */
const forced = vi.hoisted(() => ({ listenError: undefined as string | undefined }));
vi.mock("node:http", async (importOriginal) => {
  const actual = await importOriginal<typeof Http>();
  return {
    ...actual,
    createServer: (...args: Parameters<typeof actual.createServer>) => {
      const server = actual.createServer(...args);
      created.push(server);
      if (forced.listenError !== undefined) {
        const code = forced.listenError;
        server.listen = (() => {
          process.nextTick(() => server.emit("error", Object.assign(new Error(code), { code })));
          return server;
        }) as typeof server.listen;
      }
      return server;
    },
  };
});

const opened: LoopbackRedirect[] = [];
afterEach(() => {
  forced.listenError = undefined;
});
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
    const waiting = redirect.wait(new AbortController().signal, "ST-1");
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
    const waiting = redirect.wait(new AbortController().signal, "ST-1");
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
    void redirect.wait(new AbortController().signal, "S");
    await get(`${redirect.redirectUri}?code=A&state=S`);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await refused(Number(new URL(redirect.redirectUri).port))).toBe(true);
  });

  it("un autre chemin : 404, sans consommer l'usage unique", async () => {
    const redirect = await open();
    const waiting = redirect.wait(new AbortController().signal, "S");
    const origin = new URL(redirect.redirectUri).origin;
    expect((await get(`${origin}/favicon.ico`)).status).toBe(404);
    expect((await get(`${origin}/callback/devine?code=X&state=Y`)).status).toBe(404);
    await get(`${redirect.redirectUri}?code=A&state=S`);
    expect(await waiting).toMatchObject({ kind: "callback", code: "A" });
  });

  it("un en-tête Host qui n'est pas 127.0.0.1:<port> est refusé (liaison DNS)", async () => {
    const redirect = await open();
    const waiting = redirect.wait(new AbortController().signal, "S");
    const reply = await get(`${redirect.redirectUri}?code=A&state=S`, { Host: "evil.example" });
    expect(reply.status).toBe(400);
    await get(`${redirect.redirectUri}?code=B&state=S`);
    expect(await waiting).toMatchObject({ code: "B" });
  });

  it("seule la méthode GET est acceptée", async () => {
    const redirect = await open();
    const waiting = redirect.wait(new AbortController().signal, "S");
    expect((await get(`${redirect.redirectUri}?code=A&state=S`, {}, "POST")).status).toBe(405);
    await get(`${redirect.redirectUri}?code=B&state=S`);
    expect(await waiting).toMatchObject({ code: "B" });
  });

  it("signal d'arrêt : aborted, serveur fermé", async () => {
    const redirect = await open();
    const controller = new AbortController();
    const waiting = redirect.wait(controller.signal, "S");
    controller.abort();
    expect(await waiting).toEqual({ kind: "aborted" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await refused(Number(new URL(redirect.redirectUri).port))).toBe(true);
  });

  it("signal déjà interrompu : aborted tout de suite", async () => {
    const redirect = await open();
    const controller = new AbortController();
    controller.abort();
    expect(await redirect.wait(controller.signal, "S")).toEqual({ kind: "aborted" });
  });

  it("close est idempotent", async () => {
    const redirect = await open();
    await redirect.close();
    await redirect.close();
  });

  it("paramètres démesurés : ignorés", async () => {
    const redirect = await open();
    const waiting = redirect.wait(new AbortController().signal, "S");
    await get(`${redirect.redirectUri}?code=${"a".repeat(9_000)}&state=S`);
    expect(await waiting).toEqual({ kind: "callback", state: "S" });
  });

  it("une erreur du serveur après listen n'est pas fatale : l'attente s'achève en aborted", async () => {
    created.length = 0;
    const redirect = await open();
    const waiting = redirect.wait(new AbortController().signal, "S");
    expect(() => created[0]!.emit("error", new Error("EMFILE"))).not.toThrow();
    expect(await waiting).toEqual({ kind: "aborted" });
  });
});

/** Port libre trouvé dynamiquement : les tests n'occupent jamais le vrai port fixe. */
async function freePort(): Promise<number> {
  const probe = createNetServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as { port: number };
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

describe("constante du port fixe (#286)", () => {
  it("le port documenté par défaut est 38417, chemin /oauth/callback", () => {
    expect(PREREGISTERED_REDIRECT_PORT).toBe(38417);
    expect(PREREGISTERED_REDIRECT_PATH).toBe("/oauth/callback");
    expect(new NodeLoopbackRedirectReceiver().fixedRedirectUri).toBe(PREREGISTERED_REDIRECT_URI);
  });
});

describe("NodeLoopbackRedirectReceiver : adresse fixe d'un client préenregistré (#286)", () => {
  let port: number;
  let receiver: NodeLoopbackRedirectReceiver;
  beforeEach(async () => {
    port = await freePort();
    receiver = new NodeLoopbackRedirectReceiver({ fixedPort: port });
  });
  async function openFixed(): Promise<LoopbackRedirect> {
    const opening = await receiver.openFixed();
    if (!opening.ok) throw new Error("port fixe indisponible");
    opened.push(opening.redirect);
    return opening.redirect;
  }

  it("l'adresse de retour affichée suit le port réel, sur 127.0.0.1, chemin fixe", async () => {
    const expected = `http://127.0.0.1:${port}${PREREGISTERED_REDIRECT_PATH}`;
    expect(receiver.fixedRedirectUri).toBe(expected);
    const redirect = await openFixed();
    expect(redirect.redirectUri).toBe(expected);
  });

  it("entend le retour sur l'adresse fixe, une seule fois, puis ferme le port", async () => {
    const redirect = await openFixed();
    const waiting = redirect.wait(new AbortController().signal, "S");
    const reply = await get(`${redirect.redirectUri}?code=C&state=S`);
    expect(reply.status).toBe(200);
    expect(await waiting).toEqual({ kind: "callback", code: "C", state: "S" });
    await vi.waitFor(async () => expect(await refused(port)).toBe(true));
  });

  it("refuse un autre chemin, une autre méthode et un Host étranger", async () => {
    const redirect = await openFixed();
    const base = `http://127.0.0.1:${port}`;
    expect((await get(`${base}/autre`)).status).toBe(404);
    expect((await get(redirect.redirectUri, {}, "POST")).status).toBe(405);
    expect((await get(redirect.redirectUri, { Host: "evil.example" })).status).toBe(400);
  });

  it("port déjà pris : réponse dédiée port_busy, sans lever", async () => {
    const first = await openFixed();
    expect(await receiver.openFixed()).toEqual({ ok: false, reason: "port_busy" });
    await first.close();
  });

  it("port interdit par le système (EACCES) : port_forbidden, sans lever", async () => {
    forced.listenError = "EACCES";
    expect(await receiver.openFixed()).toEqual({ ok: false, reason: "port_forbidden" });
  });

  it("autre erreur d'écoute : levée (panne inattendue)", async () => {
    forced.listenError = "EMFILE";
    await expect(receiver.openFixed()).rejects.toThrow();
  });

  it("le port fixe est de nouveau libre après fermeture", async () => {
    const first = await openFixed();
    await first.close();
    const again = await receiver.openFixed();
    expect(again.ok).toBe(true);
    if (again.ok) await again.redirect.close();
  });

  it("l'ouverture éphémère garde un port variable et un chemin aléatoire", async () => {
    const a = await open();
    const b = await open();
    expect(new URL(a.redirectUri).pathname).not.toBe(PREREGISTERED_REDIRECT_PATH);
    expect(new URL(a.redirectUri).pathname).not.toBe(new URL(b.redirectUri).pathname);
  });
});

describe.each([
  ["éphémère", async () => open()],
  [
    "fixe",
    async () => {
      const opening = await new NodeLoopbackRedirectReceiver({
        fixedPort: await freePort(),
      }).openFixed();
      if (!opening.ok) throw new Error("port fixe indisponible");
      opened.push(opening.redirect);
      return opening.redirect;
    },
  ],
])("retour sans le bon state : déni de connexion refusé (%s)", (_name, openIt) => {
  it("un mauvais ou absent state reçoit 400, ne consomme pas l'usage unique ni ne ferme l'écoute", async () => {
    const redirect = await openIt();
    const waiting = redirect.wait(new AbortController().signal, "BON-STATE");
    expect((await get(`${redirect.redirectUri}?state=x`)).status).toBe(400);
    expect((await get(`${redirect.redirectUri}?code=C`)).status).toBe(400);
    expect((await get(`${redirect.redirectUri}?code=C&state=BON-STATEx`)).status).toBe(400);
    const reply = await get(`${redirect.redirectUri}?code=C&state=BON-STATE`);
    expect(reply.status).toBe(200);
    expect(await waiting).toEqual({ kind: "callback", code: "C", state: "BON-STATE" });
  });

  it("une erreur du service portant le bon state reste entendue", async () => {
    const redirect = await openIt();
    const waiting = redirect.wait(new AbortController().signal, "S");
    await get(`${redirect.redirectUri}?error=access_denied&state=S`);
    expect(await waiting).toEqual({ kind: "callback", error: "access_denied", state: "S" });
  });
});
