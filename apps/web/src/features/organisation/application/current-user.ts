/** Utilisateur connecté, tel que le connaît l'application (l'identifiant du fournisseur d'identité). */
export interface CurrentUser {
  readonly userId: string;
}

/**
 * Port d'identité : qui fait la requête en cours ? `null` : personne (pas de session). Implémenté
 * en infrastructure (Clerk en production, faux en test) ; le domaine et l'application ignorent tout
 * du fournisseur.
 */
export interface CurrentUserProvider {
  current(): Promise<CurrentUser | null>;
}
