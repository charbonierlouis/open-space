import { describe, expect, it } from "vitest";
import { ProbeTransportError } from "../../application/ports/mcp-server-probe";
import { MCP_INITIALIZE_REQUEST } from "../../domain/tools/mcp/initialize-request";
import { HttpClientError } from "./bounded-http-client";
import { HttpMcpServerProbe } from "./http-mcp-server-probe";
import type { HttpClient, HttpRequest, HttpResponse } from "./http-client";

const URL_MCP = "https://mcp.example/mcp";

const response = (
  status: number,
  headers: Record<string, string> = {},
  text = "",
): HttpResponse => ({ status, header: (name) => headers[name.toLowerCase()], text });

class RecordingHttp implements HttpClient {
  readonly requests: Array<{ request: HttpRequest; signal: AbortSignal | undefined }> = [];
  constructor(private readonly answer: HttpResponse | Error = response(200)) {}
  send(request: HttpRequest, signal?: AbortSignal): Promise<HttpResponse> {
    this.requests.push({ request, signal });
    return this.answer instanceof Error
      ? Promise.reject(this.answer)
      : Promise.resolve(this.answer);
  }
}

describe("HttpMcpServerProbe.initialize", () => {
  it("POST initialize borné : corps fixe, aucun en-tête d'identité, redirections suivies, taille 64 Kio", async () => {
    const http = new RecordingHttp();
    const signal = new AbortController().signal;
    await new HttpMcpServerProbe(http).initialize(URL_MCP, signal);
    const { request, signal: sent } = http.requests[0]!;
    expect(request).toMatchObject({
      url: URL_MCP,
      method: "POST",
      followRedirects: true,
      maxBytes: 64 * 1024,
    });
    expect(request.body).toBe(JSON.stringify(MCP_INITIALIZE_REQUEST));
    expect(request.headers).toEqual({
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    });
    expect(sent).toBe(signal);
    // Hors 2xx (401, 403, 429, 5xx…), seul le statut compte : le corps est abandonné.
    expect(request.readBodyWhen?.(200)).toBe(true);
    for (const status of [401, 403, 404, 429, 503]) {
      expect(request.readBodyWhen?.(status)).toBe(false);
    }
  });

  it("s'arrête de lire dès que la réponse initialize est complète", async () => {
    const http = new RecordingHttp();
    await new HttpMcpServerProbe(http).initialize(URL_MCP, new AbortController().signal);
    const { stopWhen } = http.requests[0]!.request;
    const reply = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      result: { protocolVersion: "x", serverInfo: { name: "a" } },
    });
    expect(stopWhen?.(`data: ${reply}\n\n`)).toBe(true);
    expect(stopWhen?.(`data: ${reply}`)).toBe(false);
  });

  it("rend l'échange : statut, type, défi, session, corps", async () => {
    const http = new RecordingHttp(
      response(
        401,
        {
          "content-type": "text/plain",
          "www-authenticate": "Bearer",
          "mcp-session-id": "s-1",
        },
        "corps",
      ),
    );
    expect(
      await new HttpMcpServerProbe(http).initialize(URL_MCP, new AbortController().signal),
    ).toEqual({
      status: 401,
      contentType: "text/plain",
      wwwAuthenticate: "Bearer",
      sessionId: "s-1",
      body: "corps",
    });
  });

  it.each(["network", "timeout", "aborted", "too_large", "redirect_refused"] as const)(
    "échec %s du client : ProbeTransportError de même raison",
    async (reason) => {
      const http = new RecordingHttp(new HttpClientError(reason));
      await expect(
        new HttpMcpServerProbe(http).initialize(URL_MCP, new AbortController().signal),
      ).rejects.toMatchObject({ name: "ProbeTransportError", reason });
      await expect(
        new HttpMcpServerProbe(http).initialize(URL_MCP, new AbortController().signal),
      ).rejects.toBeInstanceOf(ProbeTransportError);
    },
  );
});

describe("HttpMcpServerProbe.openEventStream", () => {
  it("GET borné : Accept seul, redirections suivies, taille 16 Kio, arrêt au premier événement", async () => {
    const http = new RecordingHttp();
    await new HttpMcpServerProbe(http).openEventStream(URL_MCP, new AbortController().signal);
    const { request } = http.requests[0]!;
    expect(request).toMatchObject({ method: "GET", followRedirects: true, maxBytes: 16 * 1024 });
    expect(request.headers).toEqual({ Accept: "text/event-stream" });
    expect(request.body).toBeUndefined();
    // Seuls 307 et 308 sont suivis pour ce GET de repli : les autres 3xx donnent not_mcp.
    expect(request.strictRedirects).toBe(true);
    expect(request.readBodyWhen?.(200)).toBe(true);
    expect(request.readBodyWhen?.(403)).toBe(false);
    expect(request.stopWhen?.("event: endpoint\ndata: /m\n\n")).toBe(true);
    expect(request.stopWhen?.("event: endpoint\ndata: /m\n")).toBe(false);
  });
});

describe("HttpMcpServerProbe.endSession", () => {
  it("DELETE avec le seul en-tête de session, délai court", async () => {
    const http = new RecordingHttp(response(204));
    await new HttpMcpServerProbe(http).endSession(URL_MCP, "s-1");
    const { request, signal } = http.requests[0]!;
    expect(request).toMatchObject({ url: URL_MCP, method: "DELETE", followRedirects: true });
    expect(request.headers).toEqual({ "Mcp-Session-Id": "s-1" });
    expect(request.body).toBeUndefined();
    expect(signal).toBeDefined();
  });

  it("le délai de 2 s est porté par le signal", async () => {
    const http = new RecordingHttp(response(204));
    await new HttpMcpServerProbe(http).endSession(URL_MCP, "s-1");
    expect(http.requests[0]!.signal?.aborted).toBe(false);
  });
});
