import { readInitializeResult } from "./initialize-result";
import type { ProbeExchange, ProbeFailureReason, ProbeStep } from "./probe-outcome";
import { firstSseEvents } from "./sse-events";

const is2xx = (status: number): boolean => status >= 200 && status < 300;

/** Défi d'authentification (401) ou clé requise (403) : commun aux deux transports. */
function authenticationStep(exchange: ProbeExchange): ProbeStep | undefined {
  if (exchange.status === 401) {
    return exchange.wwwAuthenticate === undefined
      ? { kind: "challenge" }
      : { kind: "challenge", wwwAuthenticate: exchange.wwwAuthenticate };
  }
  if (exchange.status === 403) return { kind: "key_required" };
  return undefined;
}

/**
 * Réponse au POST `initialize` (streamable HTTP) :
 *  - 2xx portant une réponse `initialize` valide (JSON ou flux SSE) : ouvert ; toute autre 2xx : not_mcp ;
 *  - 401 : défi à instruire ; 403 : clé requise ;
 *  - 429 et 5xx : injoignable ; autre 4xx : repli sur l'ancien transport SSE (rétrocompatibilité MCP) ;
 *  - le reste (redirection non suivie, 1xx, 204…) : not_mcp.
 */
export function interpretInitializeResponse(exchange: ProbeExchange): ProbeStep {
  const { status } = exchange;
  if (is2xx(status)) {
    const serverInfo = readInitializeResult(exchange.contentType, exchange.body);
    return serverInfo ? { kind: "open", serverInfo } : { kind: "not_mcp" };
  }
  const authentication = authenticationStep(exchange);
  if (authentication) return authentication;
  if (status === 429 || status >= 500) return { kind: "unreachable" };
  if (status >= 400 && status < 500) return { kind: "try_sse" };
  return { kind: "not_mcp" };
}

/**
 * Réponse au GET SSE (ancien transport) : 200 en `text/event-stream` dont le premier événement est
 * `endpoint` avec une donnée : ouvert ; 401 : défi ; 403 : clé requise ; tout le reste : not_mcp.
 */
export function interpretEventStreamResponse(exchange: ProbeExchange): ProbeStep {
  const authentication = authenticationStep(exchange);
  if (authentication) return authentication;
  const type = (exchange.contentType ?? "").split(";")[0]!.trim().toLowerCase();
  if (exchange.status === 200 && type === "text/event-stream") {
    const first = firstSseEvents(exchange.body)[0];
    if (first?.event === "endpoint" && first.data.trim() !== "") return { kind: "open" };
  }
  return { kind: "not_mcp" };
}

/** Échec de transport : réseau, délai ou arrêt = injoignable ; réponse démesurée ou redirection refusée = pas MCP. */
export function interpretFailure(reason: ProbeFailureReason): "unreachable" | "not_mcp" {
  return reason === "too_large" || reason === "redirect_refused" ? "not_mcp" : "unreachable";
}
