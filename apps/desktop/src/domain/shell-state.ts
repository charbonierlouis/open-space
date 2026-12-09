// État de la coque de bureau : ce que l'icône doit montrer. Objets-valeur immuables, fonctions pures.

/** Code d'appairage courant, affiché dans le menu (l'utilisateur n'a pas de terminal pour le lire). */
export interface PairingCode {
  code: string;
  /** Instant d'expiration (ms depuis l'epoch). */
  expiresAt: number;
}

/** Cycle de vie du processus qui héberge le bridge. */
export type BridgePhase = "stopped" | "starting" | "listening" | "stopping" | "failed";

/**
 * - `ok` : rien à signaler ;
 * - `signed_out` : le contrôle ne trouve aucun identifiant (avant toute tâche) ;
 * - `session_expired` : le SDK a refusé la session pendant une tâche ;
 * - `api_key_rejected` : le SDK a refusé la clé API (`/login` n'y peut rien).
 */
export type ClaudeAuthState = "ok" | "signed_out" | "session_expired" | "api_key_rejected";

/** Identifiants présents d'après un contrôle (#157), sans garantie de validité. */
export type ClaudeSignInStatus = "subscription" | "api_key" | "external" | "signed_out";

export interface ShellState {
  readonly phase: BridgePhase;
  /** Port d'écoute effectif, connu quand le bridge écoute. */
  readonly port: number | null;
  /** Pages web reliées (connexions authentifiées). */
  readonly linkedPages: number;
  /** Cause de la panne quand `phase` vaut `failed`. */
  readonly failure: string | null;
  /** Session Claude (#157) : identifiants absents, refusés par le SDK, ou rien à signaler. */
  readonly claude: ClaudeAuthState;
  /** L'utilisateur a lancé la reconnexion : le prochain contrôle réussi lève l'avertissement. */
  readonly claudeReconnecting: boolean;
  readonly pairing: PairingCode | null;
  /** Instant jusqu'auquel l'appairage est verrouillé (trop d'essais), sinon `null`. */
  readonly pairingLockedUntil: number | null;
  /**
   * Version de l'application téléchargée et prête à être installée (#81), sinon `null`. Propre à la
   * coque : survit aux redémarrages et aux pannes du bridge.
   */
  readonly updateReady: string | null;
}

export const initialShellState: ShellState = {
  phase: "stopped",
  port: null,
  linkedPages: 0,
  failure: null,
  claude: "ok",
  claudeReconnecting: false,
  pairing: null,
  pairingLockedUntil: null,
  updateReady: null,
};

/** État résumé montré à l'utilisateur : relié / en attente / erreur (+ session Claude expirée). */
export type ShellStatus =
  | { kind: "waiting" }
  | { kind: "linked"; pages: number }
  | { kind: "error"; message: string }
  | { kind: "claude-session-expired" }
  | { kind: "claude-signed-out" }
  | { kind: "claude-api-key-rejected" };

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

/** Une mise à jour de l'application est téléchargée (#81) : le menu propose de redémarrer. */
export function appUpdateReady(state: ShellState, version: string): ShellState {
  return { ...state, updateReady: version };
}

/** La mise à jour prête n'est plus disponible (nouvelle préparation en échec, #81). */
export function appUpdateCleared(state: ShellState): ShellState {
  return { ...state, updateReady: null };
}

export function claudeSessionExpired(state: ShellState): ShellState {
  return { ...state, claude: "session_expired", claudeReconnecting: false };
}

export function claudeApiKeyRejected(state: ShellState): ShellState {
  return { ...state, claude: "api_key_rejected", claudeReconnecting: false };
}

/** L'utilisateur relance la connexion à Claude : l'avertissement reste jusqu'à un contrôle réussi. */
export function claudeSessionReconnecting(state: ShellState): ShellState {
  return { ...state, claudeReconnecting: true };
}

/**
 * Résultat d'un contrôle. Il voit des identifiants PRÉSENTS, pas valides : il lève l'absence
 * d'identifiants, et un refus du SDK seulement après une reconnexion lancée par l'utilisateur.
 * Une clé API refusée reste signalée (le contrôle ne valide pas la clé).
 */
export function claudeSignInChecked(state: ShellState, status: ClaudeSignInStatus): ShellState {
  if (status === "signed_out") return { ...state, claude: "signed_out" };
  const cleared =
    state.claude === "signed_out" ||
    (state.claude === "session_expired" && state.claudeReconnecting);
  return cleared ? { ...state, claude: "ok", claudeReconnecting: false } : state;
}

/** Vrai quand `/login` peut régler l'avertissement Claude affiché. */
export function claudeLoginCanHelp(state: ShellState): boolean {
  return state.claude === "signed_out" || state.claude === "session_expired";
}

/** Une panne l'emporte sur tout ; puis la session Claude ; puis « relié » ; sinon « en attente ». */
export function statusOf(state: ShellState): ShellStatus {
  if (state.phase === "failed")
    return { kind: "error", message: state.failure ?? "erreur inconnue" };
  if (state.claude === "session_expired") return { kind: "claude-session-expired" };
  if (state.claude === "signed_out") return { kind: "claude-signed-out" };
  if (state.claude === "api_key_rejected") return { kind: "claude-api-key-rejected" };
  if (state.phase === "listening" && state.linkedPages > 0) {
    return { kind: "linked", pages: state.linkedPages };
  }
  return { kind: "waiting" };
}

/** `ABC123` devient `ABC-123`, comme dans l'app web. */
export function formatPairingCode(code: string): string {
  return `${code.slice(0, 3)}-${code.slice(3)}`;
}
