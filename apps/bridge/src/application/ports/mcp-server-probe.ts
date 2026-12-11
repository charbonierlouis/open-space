import type { ProbeExchange, ProbeFailureReason } from "../../domain/tools/probe/probe-outcome";

/** Échec d'un essai (réseau, délai, arrêt, réponse démesurée, redirection refusée) : jamais l'adresse. */
export class ProbeTransportError extends Error {
  constructor(readonly reason: ProbeFailureReason) {
    super(reason);
    this.name = "ProbeTransportError";
  }
}

/**
 * Essais réseau de la sonde d'adresse MCP (#192) : requêtes bornées (délai, taille), SANS cookie ni
 * en-tête d'identité, jamais le coffre local. Chaque essai rend l'échange (statut, en-têtes utiles,
 * corps borné) ou rejette avec `ProbeTransportError`.
 */
export interface McpServerProbe {
  /** POST `initialize` (streamable HTTP) : seule requête qui touche le serveur, aucun outil appelé. */
  initialize(url: string, signal: AbortSignal): Promise<ProbeExchange>;
  /** GET SSE (ancien transport) : le flux est coupé dès le premier événement. */
  openEventStream(url: string, signal: AbortSignal): Promise<ProbeExchange>;
  /** DELETE de la session ouverte par `initialize` (au mieux ; le délai est celui de l'adapter). */
  endSession(url: string, sessionId: string): Promise<void>;
}
