/** Nombre d'agents, tous bureaux confondus. */
export function countAgents(
  agentsByOffice: Readonly<Record<string, readonly unknown[] | undefined>>,
): number {
  return Object.values(agentsByOffice).reduce((total, agents) => total + (agents?.length ?? 0), 0);
}

export interface HeaderSummary {
  /** « N au travail » ; `null` quand l'information n'existe pas (rien n'est inventé). */
  working: string | null;
  agents: string;
}

export function headerSummary(input: {
  ready: boolean;
  agents: number;
  /** Agents en activité ; `null` si l'information n'est pas disponible. */
  working: number | null;
}): HeaderSummary | null {
  if (!input.ready) return null;
  return {
    working: input.working === null ? null : `${input.working} au travail`,
    agents: `${input.agents} agent${input.agents > 1 ? "s" : ""}`,
  };
}

/** « 2 au travail · 5 agents » (ou « 5 agents »). */
export function summaryText(summary: HeaderSummary): string {
  return summary.working === null ? summary.agents : `${summary.working} · ${summary.agents}`;
}
