import { ProbeTransportError, type McpServerProbe } from "../../application/ports/mcp-server-probe";
import { MCP_INITIALIZE_REQUEST } from "../../domain/tools/mcp/initialize-request";
import { hasInitializeResult } from "../../domain/tools/probe/initialize-result";
import type { ProbeExchange } from "../../domain/tools/probe/probe-outcome";
import { hasFirstSseEvent } from "../../domain/tools/probe/sse-events";
import { HttpClientError } from "./bounded-http-client";
import type { HttpClient, HttpRequest, HttpResponse } from "./http-client";

/** Corps lu au plus : 64 Kio pour le POST `initialize`, 16 Kio pour le GET SSE. */
const MAX_INITIALIZE_BYTES = 64 * 1024;
const MAX_EVENT_STREAM_BYTES = 16 * 1024;
/** Délai de la fermeture de session (au mieux). */
const END_SESSION_TIMEOUT_MS = 2_000;

/** Hors 2xx, seul le statut compte : un 401, 403, 429 ou 5xx peut porter une page démesurée. */
const readBodyOnSuccess = (status: number): boolean => status >= 200 && status < 300;

const INITIALIZE_BODY = JSON.stringify(MCP_INITIALIZE_REQUEST);

function toExchange(response: HttpResponse): ProbeExchange {
  const contentType = response.header("content-type");
  const wwwAuthenticate = response.header("www-authenticate");
  const sessionId = response.header("mcp-session-id");
  return {
    status: response.status,
    ...(contentType === undefined ? {} : { contentType }),
    ...(wwwAuthenticate === undefined ? {} : { wwwAuthenticate }),
    ...(sessionId === undefined ? {} : { sessionId }),
    body: response.text,
  };
}

/**
 * Essais réseau de la sonde d'adresse MCP (#192) par le client HTTP borné : aucun cookie ni en-tête
 * d'identité (seulement `Content-Type`, `Accept` et le `User-Agent` du client), jamais le coffre
 * local. Les redirections 307 et 308 vers le même hôte sont suivies (FastMCP redirige `/mcp` vers
 * `/mcp/`), jamais vers `http:` depuis `https:`.
 */
export class HttpMcpServerProbe implements McpServerProbe {
  constructor(private readonly http: HttpClient) {}

  initialize(url: string, signal: AbortSignal): Promise<ProbeExchange> {
    return this.send(
      {
        url,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: INITIALIZE_BODY,
        followRedirects: true,
        maxBytes: MAX_INITIALIZE_BYTES,
        readBodyWhen: readBodyOnSuccess,
        stopWhen: hasInitializeResult,
      },
      signal,
    );
  }

  openEventStream(url: string, signal: AbortSignal): Promise<ProbeExchange> {
    return this.send(
      {
        url,
        method: "GET",
        headers: { Accept: "text/event-stream" },
        followRedirects: true,
        maxBytes: MAX_EVENT_STREAM_BYTES,
        // Le GET de repli ne suit que 307 et 308 : les autres 3xx donnent not_mcp.
        strictRedirects: true,
        readBodyWhen: readBodyOnSuccess,
        stopWhen: hasFirstSseEvent,
      },
      signal,
    );
  }

  async endSession(url: string, sessionId: string): Promise<void> {
    await this.send(
      {
        url,
        method: "DELETE",
        headers: { "Mcp-Session-Id": sessionId },
        followRedirects: true,
        discardBody: true,
      },
      AbortSignal.timeout(END_SESSION_TIMEOUT_MS),
    );
  }

  private async send(request: HttpRequest, signal: AbortSignal): Promise<ProbeExchange> {
    try {
      return toExchange(await this.http.send(request, signal));
    } catch (err) {
      throw new ProbeTransportError(err instanceof HttpClientError ? err.reason : "network");
    }
  }
}
