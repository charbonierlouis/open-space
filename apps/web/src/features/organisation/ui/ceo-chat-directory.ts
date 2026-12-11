import type { Id } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import type { Office } from "../domain/office";
import type { ChatDirectory } from "./ceo-chat-window";

/**
 * Les noms que montrent les cartes de proposition et les agents que « Modifier » laisse choisir (tous
 * ceux de l'entreprise, sauf le CEO), lus dans l'organisation déjà chargée.
 */
export function chatDirectory(
  offices: readonly Office[],
  agentsByOffice: Readonly<Record<Id, readonly Agent[] | undefined>>,
): ChatDirectory {
  const officeNames = new Map(offices.map((office) => [office.id, office.name]));
  const agents = offices.flatMap((office) => agentsByOffice[office.id] ?? []);
  const agentNames = new Map(agents.map((agent) => [agent.id, agent.name]));
  return {
    officeName: (officeId) => officeNames.get(officeId) ?? null,
    agentName: (agentId) => agentNames.get(agentId) ?? null,
    team: agents.flatMap((agent) =>
      agent.kind === "ceo" || agent.officeId === null
        ? []
        : [
            {
              agentId: agent.id,
              name: agent.name,
              role: agent.role,
              officeId: agent.officeId,
              officeName: officeNames.get(agent.officeId) ?? "",
            },
          ],
    ),
  };
}
