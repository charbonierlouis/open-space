import { CLAUDE_LOGIN_PROTOCOL_VERSION } from "@open-space/shared/domain";

// Connexion de Claude lancée depuis le site (#216) : règles pures, sans protocole ni navigateur.

/** Pourquoi le terminal de connexion n'a pas pu s'ouvrir sur l'ordinateur. */
export type ClaudeLoginFailure = "binary_not_found" | "no_terminal";

/**
 * Raison reçue du bridge (valeur NON fiable) → raison connue. Tout ce qui sort de l'union est lu
 * `no_terminal` : l'instruction manuelle (« claude /login ») reste toujours valable.
 */
export function toClaudeLoginFailure(value: unknown): ClaudeLoginFailure {
  return value === "binary_not_found" ? "binary_not_found" : "no_terminal";
}

/** Le bridge sait-il ouvrir la connexion (version négociée ≥ v25) ? Sinon : instruction texte. */
export function supportsClaudeLogin(negotiatedVersion: number | null): boolean {
  return (negotiatedVersion ?? 0) >= CLAUDE_LOGIN_PROTOCOL_VERSION;
}
