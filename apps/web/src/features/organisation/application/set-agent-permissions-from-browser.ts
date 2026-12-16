import type { ConnectorLevels, Id, SkillLevels } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import { err, ok, type Result } from "../domain/result";
import type { CapabilityLevels } from "../domain/tool-policy";
import type { OrganisationApi } from "./organisation-api";
import type { AgentChangeFailure } from "./revise-agent-from-browser";

/**
 * Cas d'usage (navigateur) : régler les droits d'un agent : capacités (agent restreint) et/ou niveaux
 * par connecteur (#207, tout agent sauf le CEO), en un seul appel. L'API reste l'autorité (agent
 * disparu, non restreint, CEO verrouillé, niveaux invalides) ; son refus est rendu avec son code et
 * son message. Prend effet à la prochaine tâche.
 */
export class SetAgentPermissionsFromBrowser {
  constructor(private readonly api: OrganisationApi) {}

  async execute(
    agentId: Id,
    levels: CapabilityLevels | undefined,
    connectorLevels?: ConnectorLevels,
    skillLevels?: SkillLevels,
  ): Promise<Result<Agent, AgentChangeFailure>> {
    const updated = await this.api.setAgentPermissions(
      agentId,
      levels,
      connectorLevels,
      skillLevels,
    );
    if (updated.ok) return ok(updated.value);
    const failure = updated.error;
    if (failure.kind === "unavailable") return err(failure);
    return err({
      kind: "rejected",
      code: failure.code,
      message: failure.message,
      ...(failure.field === undefined ? {} : { field: failure.field }),
    });
  }
}
