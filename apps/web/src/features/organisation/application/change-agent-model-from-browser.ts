import type { Id } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import type { ModelChoice } from "../domain/model-choice";
import { err, ok, type Result } from "../domain/result";
import type { OrganisationApi } from "./organisation-api";
import type { AgentChangeFailure } from "./revise-agent-from-browser";

/**
 * Cas d'usage (navigateur) : changer le modèle Claude d'un agent embauché (#125). Le `ModelChoice` est
 * déjà valide par construction ; l'API reste l'autorité (agent disparu, CEO verrouillé `ceo_locked`).
 * Le changement prend effet à la prochaine tâche.
 */
export class ChangeAgentModelFromBrowser {
  constructor(private readonly api: OrganisationApi) {}

  async execute(agentId: Id, choice: ModelChoice): Promise<Result<Agent, AgentChangeFailure>> {
    const changed = await this.api.changeAgentModel(agentId, choice);
    if (changed.ok) return ok(changed.value);
    const failure = changed.error;
    if (failure.kind === "unavailable") return err(failure);
    return err({
      kind: "rejected",
      code: failure.code,
      message: failure.message,
      ...(failure.field === undefined ? {} : { field: failure.field }),
    });
  }
}
