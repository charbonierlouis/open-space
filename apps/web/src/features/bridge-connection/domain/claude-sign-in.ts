// Connexion de Claude sur l'ordinateur relié (#163) : sert uniquement à l'affichage.

/** `signed_in` : identifiants présents ; `signed_out` : aucun ; `unknown` : rien à afficher. */
export type ClaudeSignIn = "signed_in" | "signed_out" | "unknown";

/** Valeur non fiable reçue du bridge → état ; tout ce qui sort de l'union devient `unknown`. */
export function toClaudeSignIn(value: unknown): ClaudeSignIn {
  return value === "signed_in" || value === "signed_out" ? value : "unknown";
}
