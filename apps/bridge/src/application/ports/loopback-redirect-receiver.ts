/**
 * Ce que le navigateur rapporte en revenant sur l'adresse de retour. Valeurs NON fiables, jamais
 * affichées ni journalisées.
 */
export type RedirectOutcome =
  { kind: "callback"; code?: string; state?: string; error?: string } | { kind: "aborted" };

/** Une écoute de retour : une adresse, une seule réponse attendue, fermée après usage. */
export interface LoopbackRedirect {
  /** `http://127.0.0.1:<port>/<chemin aléatoire>` : ne sort jamais du bridge, sauf vers le service. */
  readonly redirectUri: string;
  /** Résout au premier retour valide, ou à `{ kind: "aborted" }` quand `signal` s'interrompt. */
  wait(signal: AbortSignal): Promise<RedirectOutcome>;
  /** Ferme le serveur (idempotent). */
  close(): Promise<void>;
}

/** Serveur de retour éphémère : lié à 127.0.0.1, port éphémère, chemin aléatoire, usage unique. */
export interface LoopbackRedirectReceiver {
  open(): Promise<LoopbackRedirect>;
}
