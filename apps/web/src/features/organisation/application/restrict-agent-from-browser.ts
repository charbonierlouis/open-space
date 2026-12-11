import type { AgentCapability, Id } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import { err, ok, type Result } from "../domain/result";
import type { OrganisationApi } from "./organisation-api";
import type { AgentChangeFailure } from "./revise-agent-from-browser";

/**
 * Cas d'usage (navigateur) : restreindre un agent embauché avant les permissions à des capacités
 * choisies (#185). L'API reste l'autorité (agent disparu, déjà restreint, CEO verrouillé, capacités
 * invalides) ; son refus est rendu avec son code et son message. Prend effet à la prochaine tâche.
 */
export class RestrictAgentFromBrowser {
  constructor(private readonly api: OrganisationApi) {}

  async execute(
    agentId: Id,
    capabilities: readonly AgentCapability[],
  ): Promise<Result<Agent, AgentChangeFailure>> {
    const restricted = await this.api.restrictAgent(agentId, capabilities);
    if (restricted.ok) return ok(restricted.value);
    const failure = restricted.error;
    if (failure.kind === "unavailable") return err(failure);
    return err({
      kind: "rejected",
      code: failure.code,
      message: failure.message,
      ...(failure.field === undefined ? {} : { field: failure.field }),
    });
  }
}
