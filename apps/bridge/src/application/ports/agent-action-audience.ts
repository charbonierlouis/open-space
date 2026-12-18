/**
 * Connexions authentifiées capables de recevoir une action d'organisation (#212, #213). Le registre
 * est tenu par l'interface (une connexion = un identifiant).
 */
export interface AgentActionAudience {
  /**
   * Identifiants des connexions ouvertes dont la version négociée est au moins
   * `minProtocolVersion` (celle de `agentActionProtocolVersion(action)`).
   */
  connections(minProtocolVersion: number): readonly string[];
}
