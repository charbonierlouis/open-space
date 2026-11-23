import { PROTOCOL_VERSION, type RejectionReason } from "@open-space/shared/domain";

/** Premier message reçu d'une connexion non authentifiée, vu par le domaine. */
export type HandshakeAttempt =
  /** Tout sauf un `app.hello` valide (JSON invalide, autre commande, message binaire). */
  | { kind: "other" }
  | {
      kind: "hello";
      protocolVersion: number;
      /** Comparaison du token (temps constant, fournie par un port) : évaluée en dernier. */
      tokenMatches: () => boolean;
    };

/**
 * Règle de la poignée de main : renvoie le refus à appliquer, ou `null` si la connexion est
 * authentifiée. Ordre : `invalid_message`, puis `protocol_mismatch`, puis `invalid_token`.
 */
export function decideHandshake(attempt: HandshakeAttempt): RejectionReason | null {
  if (attempt.kind !== "hello") return "invalid_message";
  if (attempt.protocolVersion !== PROTOCOL_VERSION) return "protocol_mismatch";
  if (!attempt.tokenMatches()) return "invalid_token";
  return null;
}
