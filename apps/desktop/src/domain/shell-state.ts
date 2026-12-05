// État de la coque de bureau : ce que l'icône doit montrer. Objets-valeur immuables, fonctions pures.

/** Code d'appairage courant, affiché dans le menu (l'utilisateur n'a pas de terminal pour le lire). */
export interface PairingCode {
  code: string;
  /** Instant d'expiration (ms depuis l'epoch). */
  expiresAt: number;
}

/** Cycle de vie du processus qui héberge le bridge. */
export type BridgePhase = "stopped" | "starting" | "listening" | "stopping" | "failed";

export interface ShellState {
  readonly phase: BridgePhase;
  /** Port d'écoute effectif, connu quand le bridge écoute. */
  readonly port: number | null;
  /** Pages web reliées (connexions authentifiées). */
  readonly linkedPages: number;
  /** Cause de la panne quand `phase` vaut `failed`. */
  readonly failure: string | null;
  /** Le SDK a refusé l'authentification : la session Claude a expiré. */
  readonly claudeSessionExpired: boolean;
  readonly pairing: PairingCode | null;
  /** Instant jusqu'auquel l'appairage est verrouillé (trop d'essais), sinon `null`. */
  readonly pairingLockedUntil: number | null;
}

export const initialShellState: ShellState = {
  phase: "stopped",
  port: null,
  linkedPages: 0,
  failure: null,
  claudeSessionExpired: false,
  pairing: null,
  pairingLockedUntil: null,
};

/** État résumé montré à l'utilisateur : relié / en attente / erreur (+ session Claude expirée). */
export type ShellStatus =
  | { kind: "waiting" }
  | { kind: "linked"; pages: number }
  | { kind: "error"; message: string }
  | { kind: "claude-session-expired" };

/** Le bridge démarre : tout ce qui dépendait du processus précédent est oublié. */
export function bridgeStarting(state: ShellState): ShellState {
  return {
    ...state,
    phase: "starting",
    port: null,
    linkedPages: 0,
    failure: null,
    pairing: null,
    pairingLockedUntil: null,
  };
}

export function bridgeListening(state: ShellState, port: number): ShellState {
  return { ...state, phase: "listening", port, failure: null };
}

export function bridgeStopping(state: ShellState): ShellState {
  return { ...state, phase: "stopping" };
}

export function bridgeStopped(state: ShellState): ShellState {
  return { ...state, phase: "stopped", port: null, linkedPages: 0, pairing: null };
}

export function bridgeFailed(state: ShellState, message: string): ShellState {
  return { ...state, phase: "failed", port: null, linkedPages: 0, failure: message, pairing: null };
}

export function linkedPagesChanged(state: ShellState, pages: number): ShellState {
  return { ...state, linkedPages: pages };
}

export function pairingCodeIssued(state: ShellState, pairing: PairingCode): ShellState {
  return { ...state, pairing, pairingLockedUntil: null };
}

export function pairingLocked(state: ShellState, until: number): ShellState {
  return { ...state, pairingLockedUntil: until };
}

export function claudeSessionExpired(state: ShellState): ShellState {
  return { ...state, claudeSessionExpired: true };
}

/** L'utilisateur relance la connexion à Claude : l'avertissement revient au prochain refus. */
export function claudeSessionReconnecting(state: ShellState): ShellState {
  return { ...state, claudeSessionExpired: false };
}

/** Une panne l'emporte sur tout ; puis la session Claude expirée ; puis « relié » ; sinon « en attente ». */
export function statusOf(state: ShellState): ShellStatus {
  if (state.phase === "failed")
    return { kind: "error", message: state.failure ?? "erreur inconnue" };
  if (state.claudeSessionExpired) return { kind: "claude-session-expired" };
  if (state.phase === "listening" && state.linkedPages > 0) {
    return { kind: "linked", pages: state.linkedPages };
  }
  return { kind: "waiting" };
}

/** `ABC123` devient `ABC-123`, comme dans l'app web. */
export function formatPairingCode(code: string): string {
  return `${code.slice(0, 3)}-${code.slice(3)}`;
}
