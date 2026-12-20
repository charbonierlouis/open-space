export type ClaudeConnectorLoginFailure = "binary_not_found" | "no_terminal" | "failed";

/** Le terminal de connexion n'a pas pu être ouvert : la raison dit pourquoi, rien d'autre. */
export class ClaudeConnectorLoginError extends Error {
  constructor(readonly reason: ClaudeConnectorLoginFailure) {
    super(`connexion d'un connecteur : ${reason}`);
    this.name = "ClaudeConnectorLoginError";
  }
}

/** Ouvre sur l'ordinateur un vrai terminal qui exécute `claude mcp login <nom>` (D6). */
export interface ClaudeConnectorLogin {
  /**
   * Rejette avec `ClaudeConnectorLoginError`. `closed` se résout à la fermeture du terminal quand
   * l'adapter sait la détecter ; absent sinon (le bridge relit alors la liste après un délai).
   */
  start(name: string): Promise<{ closed?: Promise<void> }>;
}
