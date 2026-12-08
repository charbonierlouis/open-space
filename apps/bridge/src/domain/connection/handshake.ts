import {
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  type OutdatedSide,
  type RejectionReason,
} from "@open-space/shared/domain";
import type { PairingCodeVerdict } from "./pairing-desk";

/** Plage de versions du protocole parlées par un côté (bornes comprises). */
export interface ProtocolRange {
  min: number;
  max: number;
}

/** Plage parlée par ce bridge. */
const OWN_RANGE: ProtocolRange = { min: MIN_PROTOCOL_VERSION, max: PROTOCOL_VERSION };

/** Plage annoncée par l'app : `protocolVersion` est son minimum, `maxProtocolVersion` son maximum. */
export interface AppProtocolRange {
  protocolVersion: number;
  /** Absent : l'app n'annonce qu'une version (site antérieur à la v13). */
  maxProtocolVersion?: number;
}

export type ProtocolNegotiation =
  | { ok: true; version: number }
  /** Plages disjointes : `outdated` est le côté à mettre à jour. */
  | { ok: false; outdated: OutdatedSide };

/**
 * Négocie la version : la plus haute commune, soit `min(app.max, own.max)`, acceptée si elle atteint
 * `max(app.min, own.min)`. Sinon, l'app est trop ancienne si son maximum est sous le minimum du
 * bridge, et le bridge est trop ancien dans les autres cas.
 */
export function negotiateProtocol(
  app: AppProtocolRange,
  own: ProtocolRange = OWN_RANGE,
): ProtocolNegotiation {
  const appMax = app.maxProtocolVersion ?? app.protocolVersion;
  const version = Math.min(appMax, own.max);
  if (version >= Math.max(app.protocolVersion, own.min)) return { ok: true, version };
  return { ok: false, outdated: appMax < own.min ? "app" : "bridge" };
}

/** Premier message reçu d'une connexion non authentifiée, vu par le domaine. */
export type HandshakeAttempt =
  /** Tout sauf un `app.hello` ou `app.pair` valide (JSON invalide, autre commande, message binaire). */
  | { kind: "other" }
  | ({
      kind: "hello";
      /** Comparaison du token (temps constant, fournie par un port) : évaluée en dernier. */
      tokenMatches: () => boolean;
    } & AppProtocolRange)
  | ({
      kind: "pair";
      /** Échange du code auprès du guichet (compte un essai) : évalué en dernier. */
      redeemCode: () => PairingCodeVerdict;
    } & AppProtocolRange);

export type HandshakeDecision =
  /** Connexion authentifiée, à cette version du protocole. */
  | { kind: "accepted"; protocolVersion: number }
  | { kind: "rejected"; reason: Exclude<RejectionReason, "protocol_mismatch"> }
  /**
   * Plages disjointes (`protocol_mismatch`). `maintenance` : le bridge est trop ancien, l'app
   * connaît la plage (`maxProtocolVersion` présent) et le token est valide : la connexion reste
   * ouverte pour la seule mise à jour de l'assistant.
   */
  | { kind: "mismatch"; outdated: OutdatedSide; maintenance: boolean };

/**
 * Règle de la poignée de main. Ordre : `invalid_message`, désaccord de protocole (ces deux refus ne
 * comptent pas comme un essai), puis `invalid_token` (app.hello) ou `too_many_attempts` puis
 * `invalid_code` (app.pair). Le token n'est comparé, avant le désaccord, que pour décider d'une
 * session de maintenance (`app.hello` seulement, jamais `app.pair`).
 */
export function decideHandshake(attempt: HandshakeAttempt): HandshakeDecision {
  if (attempt.kind === "other") return { kind: "rejected", reason: "invalid_message" };
  const negotiation = negotiateProtocol(attempt);
  if (!negotiation.ok) {
    const maintenance =
      attempt.kind === "hello" &&
      attempt.maxProtocolVersion !== undefined &&
      negotiation.outdated === "bridge" &&
      attempt.tokenMatches();
    return { kind: "mismatch", outdated: negotiation.outdated, maintenance };
  }
  const accepted = { kind: "accepted", protocolVersion: negotiation.version } as const;
  if (attempt.kind === "hello") {
    return attempt.tokenMatches() ? accepted : { kind: "rejected", reason: "invalid_token" };
  }
  const verdict = attempt.redeemCode();
  return verdict === "paired" || verdict === "paired_with_link_code"
    ? accepted
    : { kind: "rejected", reason: verdict };
}
