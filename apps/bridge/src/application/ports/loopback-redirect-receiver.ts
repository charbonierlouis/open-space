/**
 * Ce que le navigateur rapporte en revenant sur l'adresse de retour. Valeurs NON fiables, jamais
 * affichées ni journalisées.
 */
export type RedirectOutcome =
  { kind: "callback"; code?: string; state?: string; error?: string } | { kind: "aborted" };

/** Une écoute de retour : une adresse, une seule réponse attendue, fermée après usage. */
export interface LoopbackRedirect {
  /** `http://127.0.0.1:<port>/<chemin>` (aléatoire, sauf client préenregistré) : ne sort jamais du bridge, sauf vers le service. */
  readonly redirectUri: string;
  /**
   * Résout au premier retour valide, ou à `{ kind: "aborted" }` quand `signal` s'interrompt. Seul un
   * retour portant `expectedState` consomme l'usage unique : n'importe quelle page web peut joindre
   * 127.0.0.1, un retour sans le bon `state` est refusé (400) sans rien fermer (déni de connexion).
   */
  wait(signal: AbortSignal, expectedState: string): Promise<RedirectOutcome>;
  /** Ferme le serveur (idempotent). */
  close(): Promise<void>;
}

/**
 * Ouverture de l'écoute à adresse fixe (client préenregistré, #286) : `port_busy` si un autre
 * programme occupe déjà le port, `port_forbidden` si le système l'interdit (plage réservée, EACCES) :
 * ce ne sont pas des pannes, l'utilisateur peut y remédier.
 */
export type FixedRedirectOpening =
  { ok: true; redirect: LoopbackRedirect } | { ok: false; reason: "port_busy" | "port_forbidden" };

/** Serveur de retour : lié à 127.0.0.1, usage unique, fermé après le retour. */
export interface LoopbackRedirectReceiver {
  /** Parcours avec enregistrement automatique : port éphémère, chemin aléatoire. */
  open(): Promise<LoopbackRedirect>;
  /**
   * Client préenregistré : adresse FIXE (`fixedRedirectUri`), celle que l'utilisateur déclare chez le
   * service.
   */
  openFixed(): Promise<FixedRedirectOpening>;
  /** Adresse de retour que `openFixed` ouvre : celle à afficher et à déclarer chez le service. */
  readonly fixedRedirectUri: string;
}
