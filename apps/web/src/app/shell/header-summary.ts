/** Nombre d'agents, tous bureaux confondus (pastille de l'onglet « Équipe »). */
export function countAgents(
  agentsByOffice: Readonly<Record<string, readonly unknown[] | undefined>>,
): number {
  return Object.values(agentsByOffice).reduce((total, agents) => total + (agents?.length ?? 0), 0);
}
