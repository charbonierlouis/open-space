// Identification Claude de l'ordinateur (#157) : déduite des champs du compte que la CLI expose à
// la poignée de main. Elle dit si des identifiants sont PRÉSENTS, jamais s'ils sont valides.

/** Champs du compte utiles à l'identification (jamais l'e-mail ni l'organisation). */
export interface AccountRow {
  tokenSource?: string;
  apiKeySource?: string;
  apiProvider?: string;
}

/**
 * - `subscription` : jeton OAuth (abonnement Claude), la reconnexion passe par `/login` ;
 * - `api_key` : clé API, `/login` n'y peut rien ;
 * - `external` : fournisseur tiers (Bedrock, Vertex, passerelle…), authentification hors Claude ;
 * - `signed_out` : aucun identifiant chez Anthropic.
 */
export type ClaudeSignIn = "subscription" | "api_key" | "external" | "signed_out";

export function signInOf(account: AccountRow): ClaudeSignIn {
  if (account.apiKeySource) return "api_key";
  if (account.tokenSource) return "subscription";
  if (account.apiProvider && account.apiProvider !== "firstParty") return "external";
  return "signed_out";
}
