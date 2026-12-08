// Identification Claude de l'ordinateur (#157) : déduite des champs du compte que la CLI expose à
// la poignée de main. Elle dit si des identifiants sont PRÉSENTS, jamais s'ils sont valides.

/**
 * Champs du compte utiles à l'identification. L'e-mail et l'organisation ne sont jamais
 * transmis : seule leur présence l'est.
 */
export interface AccountRow {
  tokenSource?: string;
  apiKeySource?: string;
  apiProvider?: string;
  subscriptionType?: string;
  hasEmail?: boolean;
  hasOrganization?: boolean;
}

/** Type d'abonnement que la CLI renvoie quand aucun identifiant n'est présent (#167). */
const NO_SUBSCRIPTION = "Claude API";

/**
 * - `subscription` : jeton OAuth (abonnement Claude), la reconnexion passe par `/login` ;
 * - `api_key` : clé API, `/login` n'y peut rien ;
 * - `external` : fournisseur tiers (Bedrock, Vertex, passerelle…), authentification hors Claude ;
 * - `signed_out` : aucun identifiant chez Anthropic.
 */
export type ClaudeSignIn = "subscription" | "api_key" | "external" | "signed_out";

export function signInOf(account: AccountRow): ClaudeSignIn {
  if (account.apiKeySource) return "api_key";
  if (account.tokenSource || hasSubscriptionAccount(account)) return "subscription";
  if (account.apiProvider && account.apiProvider !== "firstParty") return "external";
  return "signed_out";
}

/** Une connexion par abonnement ne renseigne pas toujours `tokenSource` (#167). */
function hasSubscriptionAccount(account: AccountRow): boolean {
  if (account.hasEmail || account.hasOrganization) return true;
  return !!account.subscriptionType && account.subscriptionType !== NO_SUBSCRIPTION;
}
