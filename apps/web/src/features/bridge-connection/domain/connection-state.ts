import type { LaunchMode, OutdatedSide, RejectionReason } from "@open-space/shared/domain";
import { IDLE_UPDATE, applyUpdateStatus, type BridgeUpdateProgress } from "./bridge-update";
import { MIN_BRIDGE_VERSION, isBridgeVersionAllowed } from "./bridge-version-policy";
import { refusalSide } from "./protocol-compatibility";
import type { ConnectionSignal } from "./signals";

/** Première version du protocole qui connaît `bridge.update` : en dessous, on ne l'envoie jamais. */
export const BRIDGE_UPDATE_PROTOCOL_VERSION = 13;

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
  | "rejected"
  /**
   * L'assistant est trop ancien (protocole hors plage, ou sous la version minimale imposée) : une
   * mise à jour est nécessaire. En session de maintenance (`maintenance`), la connexion reste
   * ouverte pour la seule commande `bridge.update` ; sinon elle est fermée.
   */
  | "update_required";

/** Pourquoi l'assistant doit être mis à jour. */
export type UpdateCause =
  /** Plages de protocole disjointes : l'assistant est trop ancien pour ce site. */
  | "protocol"
  /** Version sous le minimum imposé par le site (faille de sécurité), protocole compatible. */
  | "security_minimum";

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
  /** Plus haute version du protocole annoncée par le bridge (hello ou refus). */
  bridgeProtocolVersion: number | null;
  /** Plus basse version du protocole annoncée lors d'un refus (absente chez un bridge ≤ v12). */
  bridgeMinProtocolVersion: number | null;
  /** Version du protocole négociée pour la session (`bridge.hello`). */
  negotiatedProtocolVersion: number | null;
  /** Mode de lancement du bridge ; `null` s'il ne l'annonce pas (bridge ≤ v12). */
  launchMode: LaunchMode | null;
  /** Côté trop ancien lors d'un refus de version. */
  outdated: OutdatedSide | null;
  /** Cause de l'état `update_required`. */
  updateCause: UpdateCause | null;
  /** Session de maintenance : connexion ouverte pour la seule mise à jour. */
  maintenance: boolean;
  /** Mise à jour de l'assistant demandée depuis le site. */
  update: BridgeUpdateProgress;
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
  bridgeMinProtocolVersion: null,
  negotiatedProtocolVersion: null,
  launchMode: null,
  outdated: null,
  updateCause: null,
  maintenance: false,
  update: IDLE_UPDATE,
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
  return {
    ...state,
    status: "connecting",
    rejection: null,
    outdated: null,
    updateCause: null,
    maintenance: false,
  };
}

/**
 * Effet d'un signal du bridge ; `now` est l'instant de réception (horloge fournie par l'appelant),
 * `minBridgeVersion` la version minimale de l'assistant que le site accepte.
 */
export function applySignal(
  state: BridgeState,
  signal: ConnectionSignal,
  now: number,
  minBridgeVersion: string = MIN_BRIDGE_VERSION,
): BridgeState {
  switch (signal.type) {
    case "hello": {
      const allowed = isBridgeVersionAllowed(signal.bridgeVersion, minBridgeVersion);
      return {
        ...state,
        // Sous le minimum imposé : la connexion reste (maintenance), mais seule la mise à jour passe.
        status: allowed ? "connected" : "update_required",
        updateCause: allowed ? null : "security_minimum",
        maintenance: !allowed,
        bridgeVersion: signal.bridgeVersion,
        rejection: null,
        outdated: null,
        bridgeProtocolVersion: signal.protocolVersion,
        bridgeMinProtocolVersion: null,
        negotiatedProtocolVersion: signal.protocolVersion,
        launchMode: signal.launchMode ?? null,
        update: IDLE_UPDATE,
        attempt: 0,
      };
    }
    case "rejected":
      return applyRejection(state, signal);
    case "update_status":
      return { ...state, update: applyUpdateStatus(state.update, signal) };
    case "heartbeat":
      return { ...state, lastHeartbeat: now };
    case "paired":
      // Le token est affaire de la session (BridgeConnection), pas de l'état affiché.
      return state;
  }
}

function applyRejection(
  state: BridgeState,
  signal: Extract<ConnectionSignal, { type: "rejected" }>,
): BridgeState {
  const noted: BridgeState = {
    ...state,
    rejection: signal.reason,
    bridgeProtocolVersion: signal.protocolVersion,
    bridgeMinProtocolVersion: signal.minProtocolVersion ?? null,
    launchMode: signal.launchMode ?? state.launchMode,
    outdated: null,
  };
  if (signal.reason !== "protocol_mismatch") return noted;
  const outdated = refusalSide({
    bridgeMax: signal.protocolVersion,
    bridgeMin: signal.minProtocolVersion,
    outdated: signal.outdated,
  });
  if (outdated === "app") return { ...noted, outdated };
  return {
    ...noted,
    status: "update_required",
    outdated,
    updateCause: "protocol",
    maintenance: signal.maintenance === true,
    update: IDLE_UPDATE,
  };
}

/** Le site peut-il envoyer `bridge.update` ? Seulement connexion de maintenance, protocole ≥ 13. */
export function canRequestUpdate(state: BridgeState): boolean {
  if (state.status !== "update_required" || !state.maintenance) return false;
  return (
    state.updateCause === "protocol" ||
    (state.negotiatedProtocolVersion ?? 0) >= BRIDGE_UPDATE_PROTOCOL_VERSION
  );
}

/** Redémarrage de l'assistant après une mise à jour : la reconnexion automatique le relie de nouveau. */
export function isRestarting(state: BridgeState): boolean {
  return (
    state.update.phase === "installing" &&
    (state.status === "disconnected" || state.status === "connecting")
  );
}

/** L'écran « mise à jour de l'assistant nécessaire » remplace le guide de connexion. */
export function needsUpdateScreen(state: BridgeState): boolean {
  return state.status === "update_required" || isRestarting(state);
}

/** État après une perte de connexion qui n'était pas un refus : les infos de refus ne valent plus. */
const forgetRefusal = (state: BridgeState): BridgeState => ({
  ...state,
  rejection: null,
  outdated: null,
});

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
    updateCause: null,
    maintenance: false,
  };
}

/**
 * Fermeture par le bridge. Le refus est fatal s'il est annoncé par le code de fermeture OU par
 * `bridge.rejected` déjà reçu (la fermeture peut arriver avec un autre code, ex. 1006) : on ne
 * retente pas en boucle. Sinon la reconnexion est due.
 */
export function applyClose(state: BridgeState, code: number): BridgeState {
  const closed = { ...state, lastCloseCode: code };
  if (state.status === "update_required") {
    // Après « installing » (redémarrage) ou sous le minimum imposé (coupure ordinaire) : on se
    // reconnecte. Un refus de protocole fermé par le bridge reste « mise à jour requise ».
    if (state.update.phase === "installing" || state.updateCause === "security_minimum") {
      return markDisconnected(forgetRefusal(closed));
    }
    return { ...closed, maintenance: false };
  }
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
  if (state.status === "update_required") {
    // Session de maintenance muette : on se reconnecte ; refus déjà fermé : état définitif.
    return state.maintenance
      ? markDisconnected(forgetRefusal(state))
      : { ...state, lastCloseCode: null };
  }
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
