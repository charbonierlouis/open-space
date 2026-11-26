import type { Id } from "@open-space/shared/domain";
import { err, ok, type Result } from "../domain/result";
import type { AgentChangeFailure } from "./revise-agent-from-browser";
import type { OrganisationApi } from "./organisation-api";

/**
 * Cas d'usage (navigateur) : renvoyer un agent. Le navigateur ne connaît pas les tâches : le serveur
 * est l'autorité (refus `agent_has_open_tasks` si l'agent a une tâche à faire ou en cours) et son
 * refus est transmis tel quel, pour être expliqué à l'utilisateur.
 */
export class DismissAgentFromBrowser {
  constructor(private readonly api: OrganisationApi) {}

  async execute(agentId: Id): Promise<Result<void, AgentChangeFailure>> {
    const dismissed = await this.api.dismissAgent(agentId);
    if (dismissed.ok) return ok(undefined);
    const failure = dismissed.error;
    if (failure.kind === "unavailable") return err(failure);
    return err({
      kind: "rejected",
      code: failure.code,
      message: failure.message,
      ...(failure.field === undefined ? {} : { field: failure.field }),
    });
  }
}
