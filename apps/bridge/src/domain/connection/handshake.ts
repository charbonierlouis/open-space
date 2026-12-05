import { PROTOCOL_VERSION, type RejectionReason } from "@open-space/shared/domain";
import type { PairingCodeVerdict } from "./pairing-desk";

/** Premier message reçu d'une connexion non authentifiée, vu par le domaine. */
export type HandshakeAttempt =
  /** Tout sauf un `app.hello` ou `app.pair` valide (JSON invalide, autre commande, message binaire). */
  | { kind: "other" }
  | {
      kind: "hello";
      protocolVersion: number;
      /** Comparaison du token (temps constant, fournie par un port) : évaluée en dernier. */
      tokenMatches: () => boolean;
    }
  | {
      kind: "pair";
      protocolVersion: number;
      /** Échange du code auprès du guichet (compte un essai) : évalué en dernier. */
      redeemCode: () => PairingCodeVerdict;
    };

/**
 * Règle de la poignée de main : renvoie le refus à appliquer, ou `null` si la connexion est
 * authentifiée. Ordre : `invalid_message`, `protocol_mismatch` (ces deux refus ne comptent pas comme
 * un essai), puis `invalid_token` (app.hello) ou `too_many_attempts` puis `invalid_code` (app.pair).
 */
export function decideHandshake(attempt: HandshakeAttempt): RejectionReason | null {
  if (attempt.kind === "other") return "invalid_message";
  if (attempt.protocolVersion !== PROTOCOL_VERSION) return "protocol_mismatch";
  if (attempt.kind === "hello") return attempt.tokenMatches() ? null : "invalid_token";
  const verdict = attempt.redeemCode();
  return verdict === "paired" || verdict === "paired_with_link_code" ? null : verdict;
}
