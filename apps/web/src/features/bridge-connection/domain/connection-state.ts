import type { RejectionReason } from "@open-space/shared/domain";
import type { ConnectionSignal } from "./signals";

/** Statut de la connexion au bridge local. */
export type BridgeStatus =
  /** Aucune connexion demandée (ou déconnexion volontaire). */
  | "idle"
  /** Ouverture ou handshake en cours. */
  | "connecting"
  /** `bridge.hello` reçu : session authentifiée. */
  | "connected"
  /** Connexion perdue, une reconnexion automatique est programmée. */
  | "disconnected"
  /** Refus d'appairage : pas de reconnexion automatique, l'utilisateur doit agir. */
  | "rejected";

/**
 * Raison d'un refus ou d'une perte : celles du protocole, plus `pairing_interrupted`, locale au
 * domaine web (la liaison a été perdue après l'envoi d'un code d'appairage, sans réponse : le code
 * est peut-être consommé, ce n'est pas un refus du bridge).
 */
export type BridgeRejection = RejectionReason | "pairing_interrupted";

export interface BridgeState {
  status: BridgeStatus;
  /** Version du bridge, connue une fois connecté. */
  bridgeVersion: string | null;
  /** Instant (ms) du dernier battement reçu. */
  lastHeartbeat: number | null;
  /** Raison du refus quand `status === "rejected"`. */
  rejection: BridgeRejection | null;
  /** Version du protocole annoncée par le bridge lors d'un refus. */
  bridgeProtocolVersion: number | null;
  /** Nombre de tentatives de reconnexion consécutives. */
  attempt: number;
  /** Code de la dernière fermeture, pour le diagnostic. */
  lastCloseCode: number | null;
}

export const INITIAL_BRIDGE_STATE: BridgeState = {
  status: "idle",
  bridgeVersion: null,
  lastHeartbeat: null,
  rejection: null,
  bridgeProtocolVersion: null,
  attempt: 0,
  lastCloseCode: null,
};

/**
 * Codes de fermeture annonçant un refus fatal. Dupliqués de `BRIDGE_CLOSE_CODES` (contrats, interdits
 * dans le domaine) ; un test d'infrastructure vérifie qu'ils restent identiques.
 */
export const FATAL_CLOSE_CODES: Readonly<Record<number, RejectionReason>> = {
  4001: "invalid_token",
  4002: "protocol_mismatch",
  4005: "invalid_code",
  4006: "too_many_attempts",
};

const isFatal = (reason: BridgeRejection | null): reason is RejectionReason =>
  reason === "invalid_token" ||
  reason === "protocol_mismatch" ||
  reason === "invalid_code" ||
  reason === "too_many_attempts";

/** Ouverture (ou réouverture) de la connexion : un refus précédent est oublié. */
export function startConnecting(state: BridgeState): BridgeState {
  return { ...state, status: "connecting", rejection: null };
}

/** Effet d'un signal du bridge ; `now` est l'instant de réception (horloge fournie par l'appelant). */
export function applySignal(
  state: BridgeState,
  signal: ConnectionSignal,
  now: number,
): BridgeState {
  switch (signal.type) {
    case "hello":
      return {
        ...state,
        status: "connected",
        bridgeVersion: signal.bridgeVersion,
        rejection: null,
        bridgeProtocolVersion: signal.protocolVersion,
        attempt: 0,
      };
    case "rejected":
      return { ...state, rejection: signal.reason, bridgeProtocolVersion: signal.protocolVersion };
    case "heartbeat":
      return { ...state, lastHeartbeat: now };
    case "paired":
      // Le token est affaire de la session (BridgeConnection), pas de l'état affiché.
      return state;
  }
}

/**
 * Connexion perdue sans refus (fermeture, chien de garde, échec d'ouverture) : une reconnexion est
 * due. Les informations de session (version, dernier battement) ne valent plus rien hors connexion.
 */
export function markDisconnected(state: BridgeState): BridgeState {
  return {
    ...state,
    status: "disconnected",
    attempt: state.attempt + 1,
    bridgeVersion: null,
    lastHeartbeat: null,
  };
}

/**
 * Fermeture par le bridge. Le refus est fatal s'il est annoncé par le code de fermeture OU par
 * `bridge.rejected` déjà reçu (la fermeture peut arriver avec un autre code, ex. 1006) : on ne
 * retente pas en boucle. Sinon la reconnexion est due.
 */
export function applyClose(state: BridgeState, code: number): BridgeState {
  const closed = { ...state, lastCloseCode: code };
  const fatalReason =
    FATAL_CLOSE_CODES[code] ?? (isFatal(state.rejection) ? state.rejection : null);
  if (fatalReason) {
    return {
      ...closed,
      status: "rejected",
      rejection: fatalReason,
      bridgeVersion: null,
      lastHeartbeat: null,
    };
  }
  return markDisconnected(closed);
}

/**
 * Délai maximal (ms) d'ouverture d'une tentative : au-delà, elle est abandonnée et une reconnexion
 * est programmée (pare-feu qui ignore les paquets : la socket ne s'ouvre ni ne se ferme).
 */
export const OPEN_TIMEOUT_MS = 10_000;

/**
 * Abandon de la connexion (refus fatal reçu, expiration du chien de garde ou du délai d'ouverture).
 * Un refus fatal déjà reçu (`bridge.rejected` sans fermeture de socket) mène à « rejected », sans
 * reconnexion avec le même mauvais code ; la socket n'a pas été fermée par le bridge, donc aucun
 * code de fermeture ne vaut (`lastCloseCode` remis à null). Sinon une reconnexion est due.
 */
export function applyAttemptTimeout(state: BridgeState): BridgeState {
  if (isFatal(state.rejection)) {
    return {
      ...state,
      status: "rejected",
      bridgeVersion: null,
      lastHeartbeat: null,
      lastCloseCode: null,
    };
  }
  return markDisconnected(state);
}
