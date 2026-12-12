import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { getEventListeners } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BoundedHttpClient, HttpClientError } from "./bounded-http-client";

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

const servers: Server[] = [];
async function serve(handler: Handler): Promise<string> {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.closeAllConnections();
          server.close(() => resolve());
        }),
    ),
  );
});

const failureOf = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
  } catch (err) {
    if (err instanceof HttpClientError) return err.reason;
    throw err;
  }
  return "aucune erreur";
};

describe("BoundedHttpClient", () => {
  it("GET : statut, en-tête et corps ; aucun cookie ni en-tête superflu n'est envoyé", async () => {
    let seen: IncomingMessage | undefined;
    const base = await serve((req, res) => {
      seen = req;
      res.setHeader("WWW-Authenticate", 'Bearer resource_metadata="https://x"');
      res.writeHead(401, { "Content-Type": "application/json" }).end('{"a":1}');
    });
    const response = await new BoundedHttpClient().send({
      url: `${base}/x`,
      method: "GET",
      followRedirects: false,
    });
    expect(response.status).toBe(401);
    expect(response.header("www-authenticate")).toContain("resource_metadata");
    expect(response.text).toBe('{"a":1}');
    expect(seen?.headers.cookie).toBeUndefined();
    expect(seen?.headers.authorization).toBeUndefined();
  });

  it("POST : corps et en-têtes transmis", async () => {
    let body = "";
    let type: string | undefined;
    const base = await serve((req, res) => {
      type = req.headers["content-type"];
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => res.writeHead(200).end("ok"));
    });
    const response = await new BoundedHttpClient().send({
      url: base,
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "a=1",
      followRedirects: false,
    });
    expect(response.text).toBe("ok");
    expect(body).toBe("a=1");
    expect(type).toBe("application/x-www-form-urlencoded");
  });

  it("réponse trop grosse : refusée (taille bornée)", async () => {
    const base = await serve((_req, res) => res.writeHead(200).end("x".repeat(5_000)));
    const client = new BoundedHttpClient({ maxBytes: 1_000 });
    expect(await failureOf(client.send({ url: base, method: "GET", followRedirects: false }))).toBe(
      "too_large",
    );
  });

  it("serveur trop lent : délai dépassé", async () => {
    const base = await serve(() => {
      // Ne répond jamais.
    });
    const client = new BoundedHttpClient({ timeoutMs: 50 });
    expect(await failureOf(client.send({ url: base, method: "GET", followRedirects: false }))).toBe(
      "timeout",
    );
  });

  it("signal d'arrêt : requête interrompue", async () => {
    const base = await serve(() => {});
    const controller = new AbortController();
    const pending = new BoundedHttpClient().send(
      { url: base, method: "GET", followRedirects: false },
      controller.signal,
    );
    controller.abort();
    expect(await failureOf(pending)).toBe("aborted");
  });

  it("discardBody : rend la main dès les en-têtes, sans lire un flux sans fin", async () => {
    const base = await serve((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write("data: x\n\n");
    });
    const response = await new BoundedHttpClient({ timeoutMs: 2_000 }).send({
      url: base,
      method: "GET",
      followRedirects: false,
      discardBody: true,
    });
    expect(response.status).toBe(200);
    expect(response.text).toBe("");
  });

  it("n'accumule pas d'écouteurs sur le signal d'arrêt, quel que soit le nombre de morceaux lus", async () => {
    const base = await serve(async (_req, res) => {
      res.writeHead(200);
      for (let i = 0; i < 200; i += 1) {
        res.write("x".repeat(10));
        await new Promise((resolve) => setTimeout(resolve, 1));
      }
      res.end();
    });
    const controller = new AbortController();
    let peak = 0;
    const watch = setInterval(() => {
      peak = Math.max(peak, getEventListeners(controller.signal, "abort").length);
    }, 2);
    await new BoundedHttpClient().send(
      { url: base, method: "GET", followRedirects: false },
      controller.signal,
    );
    clearInterval(watch);
    expect(peak).toBeLessThanOrEqual(3);
    expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
  });

  it("suit une redirection vers le même hôte", async () => {
    const base = await serve((req, res) => {
      if (req.url === "/a") res.writeHead(302, { Location: "/b" }).end();
      else res.writeHead(200).end("final");
    });
    const response = await new BoundedHttpClient().send({
      url: `${base}/a`,
      method: "GET",
      followRedirects: true,
    });
    expect(response.text).toBe("final");
  });

  it("refuse une redirection vers un autre hôte", async () => {
    const other = await serve((_req, res) => res.writeHead(200).end("secret"));
    const base = await serve((_req, res) =>
      res.writeHead(302, { Location: other.replace("127.0.0.1", "localhost") }).end(),
    );
    const client = new BoundedHttpClient();
    expect(await failureOf(client.send({ url: base, method: "GET", followRedirects: true }))).toBe(
      "redirect_refused",
    );
  });

  it("refuse une redirection de https vers http", async () => {
    const calls: string[] = [];
    const fetchStub = ((url: string) => {
      calls.push(url);
      return Promise.resolve(
        new Response(null, { status: 302, headers: { Location: "http://auth.example/x" } }),
      );
    }) as unknown as typeof fetch;
    const client = new BoundedHttpClient({ fetch: fetchStub });
    expect(
      await failureOf(
        client.send({ url: "https://auth.example/a", method: "GET", followRedirects: true }),
      ),
    ).toBe("redirect_refused");
    expect(calls).toEqual(["https://auth.example/a"]);
  });

  it("limite le nombre de redirections", async () => {
    const base = await serve((_req, res) => res.writeHead(302, { Location: "/loop" }).end());
    const client = new BoundedHttpClient();
    expect(await failureOf(client.send({ url: base, method: "GET", followRedirects: true }))).toBe(
      "redirect_refused",
    );
  });

  it("sans followRedirects : la redirection est rendue telle quelle, jamais suivie", async () => {
    let hits = 0;
    const base = await serve((req, res) => {
      hits += req.url === "/suite" ? 1 : 0;
      res.writeHead(307, { Location: "/suite" }).end();
    });
    const response = await new BoundedHttpClient().send({
      url: base,
      method: "POST",
      body: "x",
      followRedirects: false,
    });
    expect(response.status).toBe(307);
    expect(hits).toBe(0);
  });

  it("erreur réseau : raison « network », sans l'adresse dans le message", async () => {
    const client = new BoundedHttpClient();
    try {
      await client.send({
        url: "http://127.0.0.1:1/secret-path",
        method: "GET",
        followRedirects: false,
      });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(HttpClientError);
      expect((err as HttpClientError).reason).toBe("network");
      expect((err as Error).message).not.toContain("secret-path");
    }
  });
});

describe("BoundedHttpClient : sonde d'adresse MCP (#192)", () => {
  it("maxBytes de la requête : plus strict que celui du client", async () => {
    const base = await serve((_req, res) => res.writeHead(200).end("x".repeat(500)));
    const client = new BoundedHttpClient({ maxBytes: 10_000 });
    expect(
      await failureOf(
        client.send({ url: base, method: "GET", followRedirects: false, maxBytes: 100 }),
      ),
    ).toBe("too_large");
    const ok = await client.send({
      url: base,
      method: "GET",
      followRedirects: false,
      maxBytes: 1_000,
    });
    expect(ok.text).toHaveLength(500);
  });

  it("stopWhen : la lecture s'arrête dès que le texte lu suffit, même sur un flux sans fin", async () => {
    let closed = false;
    const base = await serve((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write("event: endpoint\ndata: /m\n\n");
      res.on("close", () => (closed = true));
    });
    const response = await new BoundedHttpClient({ timeoutMs: 5_000 }).send({
      url: base,
      method: "GET",
      followRedirects: false,
      maxBytes: 16_384,
      stopWhen: (text) => text.includes("\n\n"),
    });
    expect(response.text).toBe("event: endpoint\ndata: /m\n\n");
    await vi.waitFor(() => expect(closed).toBe(true));
  });

  it("stopWhen jamais vrai : borné par maxBytes puis par le délai", async () => {
    const base = await serve((_req, res) => {
      res.writeHead(200);
      res.write("a".repeat(300));
    });
    expect(
      await failureOf(
        new BoundedHttpClient({ timeoutMs: 2_000 }).send({
          url: base,
          method: "GET",
          followRedirects: false,
          maxBytes: 100,
          stopWhen: () => false,
        }),
      ),
    ).toBe("too_large");
  });

  it("DELETE : méthode et en-têtes transmis", async () => {
    let seen: IncomingMessage | undefined;
    const base = await serve((req, res) => {
      seen = req;
      res.writeHead(204).end();
    });
    const response = await new BoundedHttpClient().send({
      url: base,
      method: "DELETE",
      headers: { "Mcp-Session-Id": "s-1" },
      followRedirects: false,
    });
    expect(response.status).toBe(204);
    expect(seen?.method).toBe("DELETE");
    expect(seen?.headers["mcp-session-id"]).toBe("s-1");
  });

  it.each([307, 308])(
    "POST : une redirection %i vers le même hôte est suivie, corps compris",
    async (status) => {
      const bodies: string[] = [];
      const base = await serve((req, res) => {
        if (req.url === "/mcp") {
          res.writeHead(status, { Location: "/mcp/" }).end();
          return;
        }
        let body = "";
        req.on("data", (chunk) => (body += String(chunk)));
        req.on("end", () => {
          bodies.push(`${req.method} ${req.url} ${body}`);
          res.writeHead(200).end("ok");
        });
      });
      const response = await new BoundedHttpClient().send({
        url: `${base}/mcp`,
        method: "POST",
        body: '{"a":1}',
        followRedirects: true,
      });
      expect(response.text).toBe("ok");
      expect(bodies).toEqual(['POST /mcp/ {"a":1}']);
    },
  );

  it.each([301, 302, 303])("POST : une redirection %i n'est jamais suivie", async (status) => {
    const base = await serve((_req, res) => res.writeHead(status, { Location: "/suite" }).end());
    const response = await new BoundedHttpClient().send({
      url: base,
      method: "POST",
      body: "x",
      followRedirects: true,
    });
    expect(response.status).toBe(status);
  });

  it("POST : une redirection 307 vers un autre hôte est refusée", async () => {
    const other = await serve((_req, res) => res.writeHead(200).end("secret"));
    const base = await serve((_req, res) =>
      res.writeHead(307, { Location: other.replace("127.0.0.1", "localhost") }).end(),
    );
    expect(
      await failureOf(
        new BoundedHttpClient().send({
          url: base,
          method: "POST",
          body: "x",
          followRedirects: true,
        }),
      ),
    ).toBe("redirect_refused");
  });

  it("readBodyWhen faux : le corps est abandonné, sans erreur de taille", async () => {
    const base = await serve((_req, res) => res.writeHead(503).end("x".repeat(100_000)));
    const response = await new BoundedHttpClient().send({
      url: base,
      method: "GET",
      followRedirects: false,
      maxBytes: 1_000,
      readBodyWhen: (status) => status >= 200 && status < 300,
    });
    expect(response.status).toBe(503);
    expect(response.text).toBe("");
  });

  it("readBodyWhen vrai : le corps est lu et borné", async () => {
    const base = await serve((_req, res) => res.writeHead(200).end("x".repeat(100_000)));
    expect(
      await failureOf(
        new BoundedHttpClient().send({
          url: base,
          method: "GET",
          followRedirects: false,
          maxBytes: 1_000,
          readBodyWhen: () => true,
        }),
      ),
    ).toBe("too_large");
  });

  it("strictRedirects : un GET ne suit que 307 et 308", async () => {
    const base = await serve((req, res) => {
      if (req.url === "/302") res.writeHead(302, { Location: "/fin" }).end();
      else if (req.url === "/307") res.writeHead(307, { Location: "/fin" }).end();
      else res.writeHead(200).end("fin");
    });
    const client = new BoundedHttpClient();
    const refused = await client.send({
      url: `${base}/302`,
      method: "GET",
      followRedirects: true,
      strictRedirects: true,
    });
    expect(refused.status).toBe(302);
    const followed = await client.send({
      url: `${base}/307`,
      method: "GET",
      followRedirects: true,
      strictRedirects: true,
    });
    expect(followed.text).toBe("fin");
  });

  it("stopWhen n'est appelé qu'à l'arrivée d'une ligne vide, même à cheval sur deux morceaux", async () => {
    const base = await serve((_req, res) => {
      res.writeHead(200);
      res.write("data: a\n");
      setTimeout(() => {
        res.write("\ndata: b\n\n");
      }, 50);
    });
    const seenTexts: string[] = [];
    const response = await new BoundedHttpClient().send({
      url: base,
      method: "GET",
      followRedirects: false,
      stopWhen: (text) => {
        seenTexts.push(text);
        return true;
      },
    });
    expect(seenTexts).toEqual(["data: a\n\n"]);
    expect(response.text).toBe("data: a\n\n");
  });

  it("décode correctement un caractère multi-octets coupé entre deux morceaux", async () => {
    const bytes = Buffer.from("é\n\n", "utf8");
    const base = await serve((_req, res) => {
      res.writeHead(200);
      res.write(bytes.subarray(0, 1));
      setTimeout(() => res.end(bytes.subarray(1)), 50);
    });
    const response = await new BoundedHttpClient().send({
      url: base,
      method: "GET",
      followRedirects: false,
      stopWhen: () => false,
    });
    expect(response.text).toBe("é\n\n");
  });
});
