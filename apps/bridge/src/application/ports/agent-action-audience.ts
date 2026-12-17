/**
 * Connexions authentifiées capables de recevoir une action d'organisation (négociées en v23 ou
 * plus, #212). Le registre est tenu par l'interface (une connexion = un identifiant).
 */
export interface AgentActionAudience {
  /** Identifiants des connexions ouvertes qui parlent la v23 ou plus. */
  connections(): readonly string[];
}
