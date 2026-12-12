import type { McpServerProbe } from "../application/ports/mcp-server-probe";
import type { ProbeExchange } from "../domain/tools/probe/probe-outcome";

/** Réponse HTTP vue par la sonde : statut, et en option type de contenu, défi, session et corps. */
export function exchange(status: number, over: Partial<ProbeExchange> = {}): ProbeExchange {
  return { status, body: "", ...over };
}

export const INITIALIZE_REPLY = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  result: { protocolVersion: "2025-06-18", serverInfo: { name: "acme", title: "Acme" } },
});

/** Réponse `initialize` valide d'un serveur ouvert. */
export const openInitialize = (over: Partial<ProbeExchange> = {}): ProbeExchange =>
  exchange(200, { contentType: "application/json", body: INITIALIZE_REPLY, ...over });

/** Ancien transport SSE : premier événement `endpoint`. */
export const openEventStream = (): ProbeExchange =>
  exchange(200, {
    contentType: "text/event-stream",
    body: "event: endpoint\ndata: /messages?session_id=1\n\n",
  });

/** Sonde pilotée à la main : chaque essai répond ce que le test a posé, et laisse sa trace. */
export class FakeMcpServerProbe implements McpServerProbe {
  /** `initialize <url>`, `events <url>`, `end <url> <sessionId>`, dans l'ordre des appels. */
  readonly calls: string[] = [];
  readonly signals: AbortSignal[] = [];
  onInitialize: (url: string, signal: AbortSignal) => Promise<ProbeExchange> = () =>
    Promise.resolve(exchange(404));
  onEventStream: (url: string, signal: AbortSignal) => Promise<ProbeExchange> = () =>
    Promise.resolve(exchange(404));
  /** Si défini, `endSession` rejette. */
  endFailure: unknown;

  initialize(url: string, signal: AbortSignal): Promise<ProbeExchange> {
    this.calls.push(`initialize ${url}`);
    this.signals.push(signal);
    return this.onInitialize(url, signal);
  }

  openEventStream(url: string, signal: AbortSignal): Promise<ProbeExchange> {
    this.calls.push(`events ${url}`);
    this.signals.push(signal);
    return this.onEventStream(url, signal);
  }

  endSession(url: string, sessionId: string): Promise<void> {
    this.calls.push(`end ${url} ${sessionId}`);
    return this.endFailure === undefined ? Promise.resolve() : Promise.reject(this.endFailure);
  }
}
