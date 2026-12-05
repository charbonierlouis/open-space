/** Reconnexion du compte Claude (`/login` du binaire embarqué). */
export interface ClaudeLogin {
  /** Lance la connexion interactive (terminal du système) ; lève si elle ne peut pas démarrer. */
  start(): Promise<void>;
}
