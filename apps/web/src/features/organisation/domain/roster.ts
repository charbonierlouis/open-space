import type { Id } from "@open-space/shared/domain";
import type { Agent } from "./agent";
import type { Office } from "./office";

/** Agents rattachés à chaque bureau, dans l'ordre reçu ; tout bureau a une entrée (éventuellement vide). */
export type Roster = Readonly<Record<Id, readonly Agent[]>>;

/** Range les agents par bureau ; ceux sans bureau ou d'un bureau inconnu sont ignorés. */
export function groupAgentsByOffice(offices: readonly Office[], agents: readonly Agent[]): Roster {
  const roster = new Map<Id, Agent[]>(offices.map((office) => [office.id, []]));
  for (const agent of agents) {
    if (agent.officeId !== null) roster.get(agent.officeId)?.push(agent);
  }
  return Object.fromEntries(roster);
}
