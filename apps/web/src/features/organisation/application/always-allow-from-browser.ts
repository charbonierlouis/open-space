import type { Id } from "@open-space/shared/domain";
import { err, ok, type Result } from "../domain/result";
import type { AlwaysAllowed } from "./always-allow-tool";
import type { OrganisationApi } from "./organisation-api";
import type { AgentChangeFailure } from "./revise-agent-from-browser";

/**
 * Cas d'usage (navigateur) : « Toujours autoriser » (#207). À partir de l'outil d'une demande de
 * permission, l'API passe en « Automatique » le droit concerné de l'agent (capacité ou connecteur).
 * Elle reste l'autorité (CEO verrouillé, web, capacité « Jamais », agent non restreint pour une
 * capacité) ; son refus est rendu avec son code et son message. La réponse `allow` à la demande reste
 * l'affaire de l'appelant, une fois ce cas d'usage réussi.
 */
export class AlwaysAllowFromBrowser {
  constructor(private readonly api: OrganisationApi) {}

  async execute(
    agentId: Id,
    tool: string,
    skill?: string,
  ): Promise<Result<AlwaysAllowed, AgentChangeFailure>> {
    const granted = await this.api.alwaysAllow(agentId, tool, skill);
    if (granted.ok) return ok(granted.value);
    const failure = granted.error;
    if (failure.kind === "unavailable") return err(failure);
    return err({
      kind: "rejected",
      code: failure.code,
      message: failure.message,
      ...(failure.field === undefined ? {} : { field: failure.field }),
    });
  }
}
