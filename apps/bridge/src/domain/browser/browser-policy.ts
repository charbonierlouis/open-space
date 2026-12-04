/**
 * Politique du navigateur d'une session (#120), reçue avec `task.assign` :
 *  - `allowedDomains` absent : aucune restriction de domaine ;
 *  - liste vide : toute navigation vers un domaine demande l'accord de l'utilisateur ;
 *  - sinon : le domaine de chaque entrée et ses sous-domaines sont autorisés sans demande.
 */
export interface BrowserPolicy {
  readonly allowedDomains?: readonly string[];
}
