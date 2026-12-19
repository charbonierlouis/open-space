import type { ClaudeLoginFailureReason } from "@open-space/shared/domain";

/** Le terminal de connexion n'a pas pu être ouvert : la raison dit pourquoi, rien d'autre. */
export class ClaudeLoginError extends Error {
  constructor(readonly reason: ClaudeLoginFailureReason) {
    super(
      reason === "binary_not_found"
        ? "binaire Claude introuvable : impossible de se connecter"
        : "aucun terminal n'a pu être ouvert",
    );
    this.name = "ClaudeLoginError";
  }
}

/** Ouvre sur l'ordinateur un terminal qui exécute `/login` avec le binaire Claude. */
export interface ClaudeLogin {
  /** Rejette avec `ClaudeLoginError` si le binaire est introuvable ou si aucun terminal ne s'ouvre. */
  start(): Promise<void>;
}
