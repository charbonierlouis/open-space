/** Nombre d'agents, tous bureaux confondus. */
export function countAgents(
  agentsByOffice: Readonly<Record<string, readonly unknown[] | undefined>>,
): number {
  return Object.values(agentsByOffice).reduce((total, agents) => total + (agents?.length ?? 0), 0);
}

export interface HeaderSummary {
  /** « 5 agents ». */
  agents: string;
}

export function headerSummary(input: { ready: boolean; agents: number }): HeaderSummary | null {
  if (!input.ready) return null;
  return {
    agents: `${input.agents} agent${input.agents > 1 ? "s" : ""}`,
  };
}

/** Texte lu par les lecteurs d'écran (« 5 agents »). */
export function summaryText(summary: HeaderSummary): string {
  return summary.agents;
}

/** Nom accessible du bouton « N agents » : contient le texte visible, puis dit où il mène. */
export function teamButtonLabel(summary: HeaderSummary): string {
  return `${summary.agents}, Mon équipe`;
}
