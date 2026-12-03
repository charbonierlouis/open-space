import type { Id } from "@open-space/shared/domain";
import type { Agent } from "./agent";
import { isCeoAgent } from "./ceo";
import type { Office } from "./office";
import { isClaimLive, isRunningElsewhere, type Task } from "./task";

/**
 * Agent parmi lesquels le CEO choisit (#88). Même forme que `CeoTeamMember` du protocole
 * (`ceo.decide.team`) ; l'interface HTTP le vérifie à la compilation, le domaine n'importe pas les
 * contrats.
 */
export interface CeoTeamMember {
  readonly agentId: Id;
  readonly name: string;
  readonly role: string;
  readonly officeId: Id;
  readonly officeName: string;
  /** Projet du bureau (`Office.workingDirectory`), vide : aucun projet. */
  readonly project: string;
  /** L'agent a une tâche en cours (ou qui tourne ailleurs) ou réservée. */
  readonly busy: boolean;
}

/** Bornes du contrat `ceo.decide` (alignées sur le protocole : `protocol-limits.test.ts`). */
export const MAX_CEO_TEAM_SIZE = 100;
export const MAX_CEO_BRIEF_FIELD_LENGTH = 255;

const bounded = (text: string): string => text.slice(0, MAX_CEO_BRIEF_FIELD_LENGTH);

/**
 * L'équipe que le CEO peut choisir : les agents qui peuvent recevoir une tâche, dans l'ordre
 * donné, sans le CEO ni les agents sans bureau (ou dont le bureau est introuvable). Les textes
 * sont bornés au contrat du protocole ; au-delà de `MAX_CEO_TEAM_SIZE` agents, les premiers sont
 * gardés.
 */
export function buildCeoTeam(
  agents: readonly Agent[],
  offices: readonly Office[],
  tasks: readonly Task[],
  now: number,
): CeoTeamMember[] {
  const officeById = new Map(offices.map((office) => [office.id, office]));
  const busyAgents = new Set<Id>();
  for (const task of tasks) {
    const active =
      task.status === "in_progress" ||
      (task.status === "todo" && (isRunningElsewhere(task) || isClaimLive(task, now)));
    if (active && task.agentId !== null) busyAgents.add(task.agentId);
  }
  const team: CeoTeamMember[] = [];
  for (const agent of agents) {
    if (isCeoAgent(agent) || agent.officeId === null) continue;
    const office = officeById.get(agent.officeId);
    if (!office) continue;
    team.push({
      agentId: agent.id,
      name: bounded(agent.name),
      role: bounded(agent.role),
      officeId: office.id,
      officeName: bounded(office.name),
      project: bounded(office.workingDirectory),
      busy: busyAgents.has(agent.id),
    });
    if (team.length === MAX_CEO_TEAM_SIZE) break;
  }
  return team;
}
