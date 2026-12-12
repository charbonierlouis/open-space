// Sonde d'adresse MCP (#192) sur de faux serveurs locaux (127.0.0.1) : vrai client HTTP borné, vraie
// découverte OAuth, vrai adapter. Aucune requête vers un vrai service.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProbeMcpServer } from "../../application/probe-mcp-server";
import { FakeClock } from "../../testing/fake-clock";
import { FakeLogger } from "../../testing/fake-logger";
import { ManualScheduler } from "../../testing/manual-scheduler";
import { HttpMcpAuthDiscovery } from "../oauth/http-mcp-auth-discovery";
import { BoundedHttpClient } from "./bounded-http-client";
import { HttpMcpServerProbe } from "./http-mcp-server-probe";

interface Seen {
  method: string;
  url: string;
  headers: IncomingMessage["headers"];
  body: string;
  socket: IncomingMessage["socket"];
}

const servers: Server[] = [];
const seen: Seen[] = [];

/** Serveur local : `handler` répond ; chaque requête est enregistrée (méthode, chemin, en-têtes, corps). */
async function serve(
  handler: (req: Seen, res: ServerResponse, base: string) => void,
): Promise<string> {
  let base = "";
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += String(chunk)));
    req.on("end", () => {
      const entry: Seen = {
        method: req.method ?? "",
        url: req.url ?? "",
        headers: req.headers,
        body,
        socket: req.socket,
      };
      seen.push(entry);
      handler(entry, res, base);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return base;
}

afterEach(async () => {
  seen.length = 0;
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

const REPLY = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  result: { protocolVersion: "2025-06-18", serverInfo: { name: "acme-mcp", title: "Acme MCP" } },
});

const probeOf = (url: string) =>
  new ProbeMcpServer({
    probe: new HttpMcpServerProbe(new BoundedHttpClient({ timeoutMs: 2_000 })),
    discovery: new HttpMcpAuthDiscovery(new BoundedHttpClient({ timeoutMs: 2_000 })),
    clock: new FakeClock(),
    scheduler: new ManualScheduler(),
    logger: new FakeLogger(),
  }).execute("c1", url);

const json = (
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) =>
  res
    .writeHead(status, { "Content-Type": "application/json", ...headers })
    .end(JSON.stringify(body));

describe("sonde d'adresse MCP sur de faux serveurs locaux (#192)", () => {
  it("serveur ouvert en HTTP : open, nom annoncé ; un seul initialize, DELETE de la session, rien d'identité", async () => {
    const base = await serve((req, res) => {
      if (req.method === "DELETE") return void res.writeHead(204).end();
      res
        .writeHead(200, { "Content-Type": "application/json", "Mcp-Session-Id": "sess-1" })
        .end(REPLY);
    });
    expect(await probeOf(`${base}/mcp`)).toEqual({
      outcome: "open",
      transport: "http",
      serverName: "Acme MCP",
    });
    await vi.waitFor(() => expect(seen.map((s) => s.method)).toEqual(["POST", "DELETE"]), {
      timeout: 3_000,
    });
    expect(JSON.parse(seen[0]!.body)).toMatchObject({ method: "initialize", id: 1 });
    expect(seen[1]!.headers["mcp-session-id"]).toBe("sess-1");
    for (const request of seen) {
      for (const name of ["cookie", "authorization", "origin", "referer", "proxy-authorization"]) {
        expect(request.headers[name]).toBeUndefined();
      }
    }
    expect(seen.some((s) => s.body.includes("notifications/initialized"))).toBe(false);
    expect(seen.some((s) => s.body.includes("tools/"))).toBe(false);
  });

  it("serveur ouvert en HTTP avec réponse en flux SSE jamais terminé : open, lecture coupée", async () => {
    let closed = false;
    const base = await serve((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`event: message\ndata: ${REPLY}\n\n`);
      res.on("close", () => (closed = true));
    });
    expect(await probeOf(`${base}/mcp`)).toEqual({
      outcome: "open",
      transport: "http",
      serverName: "Acme MCP",
    });
    await vi.waitFor(() => expect(closed).toBe(true), { timeout: 3_000 });
  });

  it("redirection /mcp vers /mcp/ (307) : suivie, POST compris", async () => {
    const base = await serve((req, res) => {
      if (req.url === "/mcp") return void res.writeHead(307, { Location: "/mcp/" }).end();
      json(res, 200, JSON.parse(REPLY));
    });
    expect((await probeOf(`${base}/mcp`)).outcome).toBe("open");
    expect(seen.map((s) => `${s.method} ${s.url}`)).toEqual(["POST /mcp", "POST /mcp/"]);
  });

  it("ancien transport SSE : POST refusé (405), GET annonce endpoint : open en sse, sans nom", async () => {
    let closed = false;
    const base = await serve((req, res) => {
      if (req.method === "POST") return void res.writeHead(405).end();
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write("event: endpoint\ndata: /messages?session_id=1\n\n");
      res.on("close", () => (closed = true));
    });
    expect(await probeOf(`${base}/sse`)).toEqual({ outcome: "open", transport: "sse" });
    expect(seen.map((s) => s.method)).toEqual(["POST", "GET"]);
    expect(seen[1]!.headers["accept"]).toBe("text/event-stream");
    await vi.waitFor(() => expect(closed).toBe(true), { timeout: 3_000 });
  });

  it("ancien transport SSE protégé : GET 401 sans métadonnées : key_required en sse", async () => {
    const base = await serve((req, res) => res.writeHead(req.method === "POST" ? 404 : 401).end());
    expect(await probeOf(`${base}/sse`)).toEqual({ outcome: "key_required", transport: "sse" });
  });

  it("OAuth : 401 avec métadonnées de ressource et de serveur d'autorisation : oauth, sans transport", async () => {
    const base = await serve((req, res, origin) => {
      if (req.url === "/mcp") {
        return void res
          .writeHead(401, {
            "WWW-Authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
          })
          .end();
      }
      if (req.url === "/.well-known/oauth-protected-resource/mcp") {
        return json(res, 200, { resource: `${origin}/mcp`, authorization_servers: [origin] });
      }
      if (req.url === "/.well-known/oauth-authorization-server") {
        return json(res, 200, {
          issuer: origin,
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/token`,
          registration_endpoint: `${origin}/register`,
          code_challenge_methods_supported: ["S256"],
        });
      }
      res.writeHead(404).end();
    });
    expect(await probeOf(`${base}/mcp`)).toEqual({ outcome: "oauth" });
  });

  it("avec clé : 401 sans métadonnées, ou 403 : key_required", async () => {
    const unauthorized = await serve((_req, res) => res.writeHead(401).end());
    expect(await probeOf(`${unauthorized}/mcp`)).toEqual({ outcome: "key_required" });
    const forbidden = await serve((_req, res) => res.writeHead(403).end("SECRET-CORPS"));
    const result = await probeOf(`${forbidden}/mcp`);
    expect(result).toEqual({ outcome: "key_required" });
    expect(JSON.stringify(result)).not.toContain("SECRET");
  });

  it.each([
    [
      "page HTML",
      (res: ServerResponse) =>
        res.writeHead(200, { "Content-Type": "text/html" }).end("<html>SECRET-CORPS</html>"),
    ],
    [
      "nœud JSON-RPC quelconque",
      (res: ServerResponse) =>
        json(res, 200, { jsonrpc: "2.0", id: 1, error: { code: -32601, message: "SECRET-CORPS" } }),
    ],
    [
      "réponse démesurée",
      (res: ServerResponse) =>
        res.writeHead(200, { "Content-Type": "application/json" }).end("x".repeat(200_000)),
    ],
    [
      "redirection ailleurs",
      (res: ServerResponse) => res.writeHead(302, { Location: "https://example.invalid/" }).end(),
    ],
  ])("pas un serveur MCP (%s) : not_mcp, sans rien du corps", async (_label, answer) => {
    const base = await serve((_req, res) => answer(res));
    const result = await probeOf(`${base}/mcp`);
    expect(result).toEqual({ outcome: "not_mcp" });
  });

  it("injoignable : port fermé, ou serveur en erreur : unreachable", async () => {
    // Un serveur qui coupe la connexion : pas de port fermé qu'un autre test pourrait reprendre.
    const cutting = await serve((req) => req.socket.destroy());
    expect(await probeOf(`${cutting}/mcp`)).toEqual({ outcome: "unreachable" });
    const failing = await serve((_req, res) => res.writeHead(503).end());
    expect(await probeOf(`${failing}/mcp`)).toEqual({ outcome: "unreachable" });
  });

  it("serveur trop lent : unreachable (délai par requête)", async () => {
    const base = await serve(() => undefined);
    const slow = new ProbeMcpServer({
      probe: new HttpMcpServerProbe(new BoundedHttpClient({ timeoutMs: 100 })),
      discovery: new HttpMcpAuthDiscovery(new BoundedHttpClient({ timeoutMs: 100 })),
      clock: new FakeClock(),
      scheduler: new ManualScheduler(),
      logger: new FakeLogger(),
    });
    expect(await slow.execute("c1", `${base}/mcp`)).toEqual({ outcome: "unreachable" });
  });

  it("http: vers un hôte non local : refusé avant toute requête", async () => {
    expect(await probeOf("http://mcp.example.invalid/mcp")).toEqual({ outcome: "invalid" });
    expect(seen).toEqual([]);
  });

  const HTML_20K = `<html>${"x".repeat(20 * 1024)}</html>`;

  it("GET de repli en 403 avec 20 Kio de HTML : key_required en sse (le corps est abandonné)", async () => {
    const base = await serve((req, res) =>
      req.method === "POST"
        ? void res.writeHead(404).end()
        : void res.writeHead(403, { "Content-Type": "text/html" }).end(HTML_20K),
    );
    expect(await probeOf(`${base}/sse`)).toEqual({ outcome: "key_required", transport: "sse" });
  });

  it("503 avec un gros corps : unreachable, pas not_mcp", async () => {
    const base = await serve((_req, res) => void res.writeHead(503).end("x".repeat(200_000)));
    expect(await probeOf(`${base}/mcp`)).toEqual({ outcome: "unreachable" });
  });

  it("401 avec un gros corps et des métadonnées : oauth", async () => {
    const base = await serve((req, res, origin) => {
      if (req.url === "/mcp") {
        return void res
          .writeHead(401, {
            "WWW-Authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
          })
          .end("x".repeat(200_000));
      }
      if (req.url === "/.well-known/oauth-protected-resource/mcp") {
        return json(res, 200, { resource: `${origin}/mcp`, authorization_servers: [origin] });
      }
      if (req.url === "/.well-known/oauth-authorization-server") {
        return json(res, 200, {
          issuer: origin,
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/token`,
          registration_endpoint: `${origin}/register`,
          code_challenge_methods_supported: ["S256"],
        });
      }
      res.writeHead(404).end();
    });
    expect(await probeOf(`${base}/mcp`)).toEqual({ outcome: "oauth" });
  });

  it("GET de repli : une redirection 302 n'est pas suivie (not_mcp), une 307 l'est", async () => {
    const stream = (res: ServerResponse) => {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write("event: endpoint\ndata: /m\n\n");
    };
    const base302 = await serve((req, res) => {
      if (req.method === "POST") return void res.writeHead(404).end();
      if (req.url === "/sse") return void res.writeHead(302, { Location: "/sse2" }).end();
      stream(res);
    });
    expect(await probeOf(`${base302}/sse`)).toEqual({ outcome: "not_mcp" });
    const base307 = await serve((req, res) => {
      if (req.method === "POST") return void res.writeHead(404).end();
      if (req.url === "/sse") return void res.writeHead(307, { Location: "/sse2" }).end();
      stream(res);
    });
    expect(await probeOf(`${base307}/sse`)).toEqual({ outcome: "open", transport: "sse" });
  });
});
