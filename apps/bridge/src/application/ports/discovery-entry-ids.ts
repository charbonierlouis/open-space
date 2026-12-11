/** Génération des identifiants opaques des entrées découvertes (#148). */
export interface DiscoveryEntryIds {
  /**
   * Identifiant aléatoire d'au moins 128 bits, au format de `DISCOVERY_ENTRY_ID_PATTERN` (base64url) :
   * jamais dérivé d'un chemin, d'un nom ni d'un contenu.
   */
  newEntryId(): string;
}
